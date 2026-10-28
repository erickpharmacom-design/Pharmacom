-- Corrige orders.process_abacatepay_webhook: um evento gravado sem ser processado
-- (pagamento não encontrado naquela hora) agora é processado no reenvio, em vez de
-- responder "duplicado" para sempre. O resto da função é idêntico ao de produção.
-- ATENÇÃO: ainda não aplicada em produção.

CREATE OR REPLACE FUNCTION orders.process_abacatepay_webhook(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'inventory', 'public'
    AS $$
declare
  v_webhook_event_id text;
  v_event_type text;
  v_api_version integer;
  v_dev_mode boolean;

  v_data jsonb;
  v_metadata jsonb;

  v_payment_id bigint;
  v_sale_order_id bigint;
  v_external_id text;
  v_abacate_payment_id text;
  v_status text;

  v_event_row_id bigint;
  v_already_processed boolean;

  v_stock_already_deducted boolean;
begin
  if p_payload is null then
    raise exception 'p_payload é obrigatório';
  end if;

  v_webhook_event_id := p_payload ->> 'id';
  v_event_type := p_payload ->> 'event';
  v_api_version := nullif(p_payload ->> 'apiVersion', '')::integer;
  v_dev_mode := coalesce((p_payload ->> 'devMode')::boolean, false);

  v_data := p_payload -> 'data';
  v_metadata := coalesce(v_data -> 'metadata', '{}'::jsonb);

  v_payment_id := nullif(v_metadata ->> 'payment_id', '')::bigint;
  v_sale_order_id := nullif(v_metadata ->> 'sale_order_id', '')::bigint;
  v_external_id := coalesce(v_data ->> 'externalId', v_metadata ->> 'external_id');
  v_abacate_payment_id := v_data ->> 'id';
  v_status := lower(coalesce(v_data ->> 'status', ''));

  if v_webhook_event_id is null or v_webhook_event_id = '' then
    raise exception 'Webhook sem id';
  end if;

  if v_event_type is null or v_event_type = '' then
    raise exception 'Webhook sem event';
  end if;

  insert into orders.abacatepay_webhook_events (
    webhook_event_id,
    event_type,
    api_version,
    dev_mode,
    sale_order_id,
    payment_id,
    raw_payload
  )
  values (
    v_webhook_event_id,
    v_event_type,
    v_api_version,
    v_dev_mode,
    v_sale_order_id,
    v_payment_id,
    p_payload
  )
  on conflict (webhook_event_id) do nothing
  returning id into v_event_row_id;

  if v_event_row_id is null then
    -- for update: dois reenvios simultâneos não processam o mesmo evento duas vezes.
    select id, processed
      into v_event_row_id, v_already_processed
    from orders.abacatepay_webhook_events
    where webhook_event_id = v_webhook_event_id
    for update;

    if coalesce(v_already_processed, false) then
      return jsonb_build_object(
        'success', true,
        'duplicate', true,
        'already_processed', true,
        'webhook_event_id', v_webhook_event_id
      );
    end if;

    -- Evento gravado numa tentativa que não processou (ex.: pagamento ainda não existia).
    -- Antes, todo reenvio respondia "duplicado" e o pagamento nunca era processado.
    update orders.abacatepay_webhook_events
    set raw_payload = p_payload,
        processing_error = null
    where id = v_event_row_id;
  end if;

  if v_payment_id is null then
    select ap.id, ap.sale_order_id
      into v_payment_id, v_sale_order_id
    from orders.abacatepay_payments ap
    where ap.abacate_payment_id = v_abacate_payment_id
       or ap.external_id = v_external_id
    limit 1;
  end if;

  if v_payment_id is null then
    update orders.abacatepay_webhook_events
    set processing_error = 'Pagamento não encontrado',
        processed = false
    where id = v_event_row_id;

    return jsonb_build_object(
      'success', false,
      'error', 'Pagamento não encontrado',
      'event', v_event_type,
      'abacate_payment_id', v_abacate_payment_id,
      'external_id', v_external_id
    );
  end if;

  select ap.sale_order_id, ap.stock_deducted_at is not null
    into v_sale_order_id, v_stock_already_deducted
  from orders.abacatepay_payments ap
  where ap.id = v_payment_id;

  if v_event_type in ('checkout.completed', 'transparent.completed') then
    update orders.abacatepay_payments
    set
      status = 'paid',
      payment_status = 'paid',
      raw_webhook_response = p_payload,
      paid_at = coalesce(paid_at, now()),
      processed_at = now()
    where id = v_payment_id;

    update orders.sale_orders
    set
      status = 'paid',
      updated_at = now()
    where id = v_sale_order_id;

    if coalesce(v_stock_already_deducted, false) = false then
      insert into inventory.stock_movements (
        product_id,
        quantity,
        reference_type,
        reference_id,
        notes
      )
      select
        soi.product_id,
        soi.quantity * -1,
        'sale_order',
        v_sale_order_id,
        'Baixa automática por pagamento aprovado AbacatePay'
      from orders.sale_order_items soi
      where soi.sale_order_id = v_sale_order_id;

      insert into inventory.stock_balances (
        product_id,
        quantity,
        updated_at
      )
      select
        soi.product_id,
        soi.quantity * -1,
        now()
      from orders.sale_order_items soi
      where soi.sale_order_id = v_sale_order_id
      on conflict (product_id) do update
      set quantity = inventory.stock_balances.quantity + excluded.quantity,
          updated_at = now();

      update orders.abacatepay_payments
      set stock_deducted_at = now()
      where id = v_payment_id;
    end if;

  elsif v_event_type in ('checkout.refunded', 'transparent.refunded') then
    update orders.abacatepay_payments
    set
      status = 'refunded',
      payment_status = 'refunded',
      raw_webhook_response = p_payload,
      processed_at = now()
    where id = v_payment_id;

    update orders.sale_orders
    set
      status = 'cancelled',
      updated_at = now()
    where id = v_sale_order_id;

  elsif v_event_type in ('checkout.disputed', 'transparent.disputed') then
    update orders.abacatepay_payments
    set
      status = 'disputed',
      payment_status = 'failed',
      raw_webhook_response = p_payload,
      processed_at = now()
    where id = v_payment_id;

  else
    update orders.abacatepay_payments
    set
      raw_webhook_response = p_payload,
      processed_at = now()
    where id = v_payment_id;
  end if;

  update orders.abacatepay_webhook_events
  set
    sale_order_id = v_sale_order_id,
    payment_id = v_payment_id,
    processed = true,
    processed_at = now()
  where id = v_event_row_id;

  return jsonb_build_object(
    'success', true,
    'duplicate', false,
    'event', v_event_type,
    'webhook_event_id', v_webhook_event_id,
    'sale_order_id', v_sale_order_id,
    'payment_id', v_payment_id,
    'stock_deducted', v_event_type in ('checkout.completed', 'transparent.completed') and coalesce(v_stock_already_deducted, false) = false
  );

exception
  when others then
    if v_event_row_id is not null then
      update orders.abacatepay_webhook_events
      set processing_error = sqlerrm,
          processed = false
      where id = v_event_row_id;
    end if;

    raise;
end;
$$;
