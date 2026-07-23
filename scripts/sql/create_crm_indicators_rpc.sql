-- =============================================================================
-- Indicadores CRM: RPC única com os indicadores que o banco já suporta hoje
-- (Racional de Indicadores CRM — somente os "que dão com precisão", sem backfill)
--
-- Cria:
--   orders.get_crm_indicators(p_start_date, p_end_date) — retorna jsonb único com:
--     - totals           — faturamento, pedidos, ticket médio, unidades, receita
--                          líquida (sem impostos), CMV e margem bruta (geral)
--     - monthly_series   — mês a mês: faturamento, pedidos, ticket médio,
--                          taxa de crescimento, novos x recorrentes (clientes e
--                          receita), frete, seguro, pix x cartão, descontos,
--                          receita líquida, CMV e margem bruta
--     - geo              — ranking de vendas por UF e por cidade
--     - logistics        — prazo médio de entrega (geral e por UF)
--     - payments_quality — taxa de chargeback (disputed) e reembolso (refunded)
--     - crm              — LTV médio (gasto acumulado), taxa de recompra,
--                          frequência de compra, intervalo médio entre compras
--     - stock            — cobertura de estoque em dias (saldo ÷ média diária
--                          de venda 30d), zerados com venda recente e abaixo
--                          do mínimo; taxa de ruptura real (demanda perdida)
--                          fica de fora — não é registrada no banco
--
-- Filtro de período (p_start_date / p_end_date, ambos opcionais):
--   Recebidos como TEXT (não date) de propósito: o node HyperFlow que chama
--   essa RPC interpola a variável dentro de aspas no JSON do body, então
--   quando o front não manda data (filtro "Tudo") o parâmetro chega como
--   string vazia (''), não como chave ausente/null. Se o parâmetro fosse
--   `date`, o PostgREST já rejeitaria a coerção de '' pra date antes mesmo
--   de a função rodar. Por isso a conversão pra date acontece aqui dentro,
--   tolerando '' / espaços / null como "sem filtro".
--   Quando efetivamente informados, restringe totals/monthly_series/geo/
--   logistics/payments_quality/crm às vendas com sale_date dentro do
--   intervalo (inclusive nas duas pontas). `stock` não é afetado pelo
--   período: é sempre o saldo atual + velocidade de venda dos últimos 30
--   dias corridos, por natureza um retrato do "agora".
--
-- Base de "venda paga": orders.v_paid_sales (mesma do scoreboard):
--   payment_status = 'paid' AND processed_at IS NOT NULL AND status <> 'cancelled'
-- Chargeback/refund usam orders.abacatepay_payments (todas as transações),
-- filtradas pela data do pedido (sale_orders.created_at) quando há período.
--
-- "Margem" significa sempre margem sobre a venda:
--   (receita líquida - CMV) / receita líquida, limitada entre 0% e 100%.
-- Não é markup sobre custo. O CMV é calculado na hora via
-- catalog.products.cost_price (custo ATUAL do produto — se o custo mudar no
-- cadastro, a margem histórica muda).
-- Receita líquida = subtotal (produtos, antes do desconto) − descontos;
-- devoluções já ficam fora porque v_paid_sales só tem pagamentos 'paid';
-- impostos não existem no banco.
--
-- Acesso: somente service_role.
-- =============================================================================

drop function if exists orders.get_crm_indicators();
drop function if exists orders.get_crm_indicators(date, date);

create or replace function orders.get_crm_indicators(
  p_start_date text default null,
  p_end_date text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'orders', 'public'
as $function$
declare
  v_start_date date;
  v_end_date   date;
  v_totals    jsonb;
  v_monthly   jsonb;
  v_geo_state jsonb;
  v_geo_city  jsonb;
  v_logistics jsonb;
  v_payments  jsonb;
  v_crm       jsonb;
  v_stock     jsonb;
begin
  -- string vazia / só espaço / null viram "sem filtro" (histórico completo)
  v_start_date := nullif(trim(p_start_date), '')::date;
  v_end_date   := nullif(trim(p_end_date), '')::date;

  -- ---------------------------------------------------------------------------
  -- Totais gerais (todo o histórico, ou apenas o período informado)
  -- ---------------------------------------------------------------------------
  select jsonb_build_object(
    'revenue', coalesce(sum(ps.total_amount), 0),
    'orders', count(*),
    'avg_ticket', coalesce(round(avg(ps.total_amount), 2), 0),
    'units', coalesce(sum(u.units), 0),
    'unique_clients', count(distinct ps.client_id),
    'shipping_total', coalesce(sum(ps.shipping_value), 0),
    'insurance_total', coalesce(sum(ps.insurance_value), 0),
    'product_revenue', coalesce(sum(so.subtotal), 0),
    'discounts_total', coalesce(sum(so.discount), 0),
    'net_revenue', coalesce(sum(so.subtotal - coalesce(so.discount, 0)), 0),
    'cmv_total', coalesce(sum(oc.cmv), 0),
    'gross_margin_value', coalesce(sum(so.subtotal - coalesce(so.discount, 0)), 0) - coalesce(sum(oc.cmv), 0),
    'gross_margin_pct', case when coalesce(sum(so.subtotal - coalesce(so.discount, 0)), 0) > 0
      then greatest(0, least(100,
        round((coalesce(sum(so.subtotal - coalesce(so.discount, 0)), 0) - coalesce(sum(oc.cmv), 0))
          / sum(so.subtotal - coalesce(so.discount, 0)) * 100, 1)))
      else null end,
    'first_sale_date', min(ps.sale_date),
    'last_sale_date', max(ps.sale_date)
  )
  into v_totals
  from orders.v_paid_sales ps
  join orders.sale_orders so on so.id = ps.sale_order_id
  left join (
    select sale_order_id, sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) u on u.sale_order_id = ps.sale_order_id
  left join (
    select soi.sale_order_id, sum(soi.quantity * coalesce(p.cost_price, 0)) as cmv
    from orders.sale_order_items soi
    left join catalog.products p on p.id = soi.product_id
    group by soi.sale_order_id
  ) oc on oc.sale_order_id = ps.sale_order_id
  where (v_start_date is null or ps.sale_date >= v_start_date)
    and (v_end_date is null or ps.sale_date <= v_end_date);

  -- ---------------------------------------------------------------------------
  -- Série mensal: faturamento, pedidos, ticket médio, crescimento MoM,
  -- clientes novos x recorrentes, frete, seguro, receita líquida e margem bruta
  -- Cliente "novo" no mês = primeira compra paga aconteceu naquele mês.
  -- Sempre histórico completo (não é afetada pelo filtro de período) — é uma
  -- série de tendência mês a mês, não um indicador do período selecionado.
  -- ---------------------------------------------------------------------------
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', to_char(m.month_start, 'YYYY-MM'),
    'revenue', m.revenue,
    'orders', m.orders,
    'avg_ticket', m.avg_ticket,
    'units', m.units,
    'unique_clients', m.unique_clients,
    'new_clients', m.new_clients,
    'returning_clients', m.returning_clients,
    'new_clients_revenue', coalesce(m.new_clients_revenue, 0),
    'returning_clients_revenue', coalesce(m.returning_clients_revenue, 0),
    'new_clients_orders', m.new_clients_orders,
    'returning_clients_orders', m.returning_clients_orders,
    'shipping_total', m.shipping_total,
    'shipping_per_order', case when m.orders > 0
      then round(m.shipping_total / m.orders, 2) else 0 end,
    'insurance_total', m.insurance_total,
    'pix_revenue', coalesce(m.pix_revenue, 0),
    'card_revenue', coalesce(m.card_revenue, 0),
    'discounts_total', m.discounts_total,
    'net_revenue', m.net_revenue,
    'cmv', m.cmv,
    'gross_margin_value', m.net_revenue - m.cmv,
    'gross_margin_pct', case when m.net_revenue > 0
      then greatest(0, least(100,
        round((m.net_revenue - m.cmv) / m.net_revenue * 100, 1)))
      else null end,
    'growth_pct', case when m.prev_revenue > 0
      then round((m.revenue - m.prev_revenue) / m.prev_revenue * 100, 1)
      else null end
  ) order by m.month_start), '[]'::jsonb)
  into v_monthly
  from (
    select mm.*, lag(mm.revenue) over (order by mm.month_start) as prev_revenue
    from (
      select
        date_trunc('month', ps.sale_date)::date as month_start,
        sum(ps.total_amount) as revenue,
        count(*) as orders,
        round(avg(ps.total_amount), 2) as avg_ticket,
        coalesce(sum(u.units), 0) as units,
        count(distinct ps.client_id) as unique_clients,
        count(distinct ps.client_id) filter (
          where date_trunc('month', f.first_date) = date_trunc('month', ps.sale_date)
        ) as new_clients,
        count(distinct ps.client_id) filter (
          where date_trunc('month', f.first_date) < date_trunc('month', ps.sale_date)
        ) as returning_clients,
        sum(ps.total_amount) filter (
          where date_trunc('month', f.first_date) = date_trunc('month', ps.sale_date)
        ) as new_clients_revenue,
        sum(ps.total_amount) filter (
          where date_trunc('month', f.first_date) < date_trunc('month', ps.sale_date)
        ) as returning_clients_revenue,
        count(*) filter (
          where date_trunc('month', f.first_date) = date_trunc('month', ps.sale_date)
        ) as new_clients_orders,
        count(*) filter (
          where date_trunc('month', f.first_date) < date_trunc('month', ps.sale_date)
        ) as returning_clients_orders,
        coalesce(sum(ps.shipping_value), 0) as shipping_total,
        coalesce(sum(ps.insurance_value), 0) as insurance_total,
        sum(ps.total_amount) filter (where ps.payment_type = 'pix') as pix_revenue,
        sum(ps.total_amount) filter (where ps.payment_type = 'credit_card') as card_revenue,
        coalesce(sum(so.discount), 0) as discounts_total,
        coalesce(sum(so.subtotal - coalesce(so.discount, 0)), 0) as net_revenue,
        coalesce(sum(oc.cmv), 0) as cmv
      from orders.v_paid_sales ps
      join orders.sale_orders so on so.id = ps.sale_order_id
      left join (
        select sale_order_id, sum(quantity) as units
        from orders.sale_order_items
        group by sale_order_id
      ) u on u.sale_order_id = ps.sale_order_id
      left join (
        select soi.sale_order_id, sum(soi.quantity * coalesce(p.cost_price, 0)) as cmv
        from orders.sale_order_items soi
        left join catalog.products p on p.id = soi.product_id
        group by soi.sale_order_id
      ) oc on oc.sale_order_id = ps.sale_order_id
      join (
        select client_id, min(sale_date) as first_date
        from orders.v_paid_sales
        group by client_id
      ) f on f.client_id = ps.client_id
      group by date_trunc('month', ps.sale_date)::date
    ) mm
  ) m;

  -- ---------------------------------------------------------------------------
  -- Vendas por UF (endereço de entrega, com fallback no endereço principal)
  -- ---------------------------------------------------------------------------
  select coalesce(jsonb_agg(jsonb_build_object(
    'uf', x.uf,
    'revenue', x.revenue,
    'orders', x.orders,
    'clients', x.clients,
    'avg_ticket', x.avg_ticket
  ) order by x.revenue desc), '[]'::jsonb)
  into v_geo_state
  from (
    select
      coalesce(nullif(trim(c.delivery_state), ''), c.main_state) as uf,
      sum(ps.total_amount) as revenue,
      count(*) as orders,
      count(distinct ps.client_id) as clients,
      round(avg(ps.total_amount), 2) as avg_ticket
    from orders.v_paid_sales ps
    join contacts.clients c on c.id = ps.client_id
    where (v_start_date is null or ps.sale_date >= v_start_date)
      and (v_end_date is null or ps.sale_date <= v_end_date)
    group by 1
  ) x;

  -- ---------------------------------------------------------------------------
  -- Ranking de vendas por cidade (top 20)
  -- ---------------------------------------------------------------------------
  select coalesce(jsonb_agg(jsonb_build_object(
    'city', x.city,
    'uf', x.uf,
    'revenue', x.revenue,
    'orders', x.orders,
    'clients', x.clients,
    'avg_ticket', x.avg_ticket
  ) order by x.revenue desc), '[]'::jsonb)
  into v_geo_city
  from (
    select
      coalesce(nullif(trim(c.delivery_city), ''), c.main_city) as city,
      coalesce(nullif(trim(c.delivery_state), ''), c.main_state) as uf,
      sum(ps.total_amount) as revenue,
      count(*) as orders,
      count(distinct ps.client_id) as clients,
      round(avg(ps.total_amount), 2) as avg_ticket
    from orders.v_paid_sales ps
    join contacts.clients c on c.id = ps.client_id
    where (v_start_date is null or ps.sale_date >= v_start_date)
      and (v_end_date is null or ps.sale_date <= v_end_date)
    group by 1, 2
    order by sum(ps.total_amount) desc
    limit 20
  ) x;

  -- ---------------------------------------------------------------------------
  -- Logística: prazo médio de entrega (delivered_at − shipped_at), geral e por UF
  -- Escopo pelo pedido (sale_orders.created_at) quando há período informado.
  -- ---------------------------------------------------------------------------
  select jsonb_build_object(
    'shipped_orders', count(*) filter (where t.shipped_at is not null),
    'delivered_orders', count(*) filter (
      where t.delivered_at is not null and t.shipped_at is not null
    ),
    'avg_delivery_days', round((
      avg(extract(epoch from t.delivered_at - t.shipped_at) / 86400.0) filter (
        where t.delivered_at is not null and t.shipped_at is not null
      )
    )::numeric, 1),
    'by_state', coalesce((
      select jsonb_agg(jsonb_build_object(
        'uf', y.uf,
        'delivered_orders', y.delivered_orders,
        'avg_delivery_days', y.avg_days
      ) order by y.avg_days)
      from (
        select
          coalesce(nullif(trim(c.delivery_state), ''), c.main_state) as uf,
          count(*) as delivered_orders,
          round(avg(
            extract(epoch from t2.delivered_at - t2.shipped_at) / 86400.0
          )::numeric, 1) as avg_days
        from orders.sale_order_tracking t2
        join orders.sale_orders so on so.id = t2.sale_order_id
        join contacts.clients c on c.id = so.client_id
        where t2.delivered_at is not null
          and t2.shipped_at is not null
          and (v_start_date is null or so.created_at::date >= v_start_date)
          and (v_end_date is null or so.created_at::date <= v_end_date)
        group by 1
      ) y
    ), '[]'::jsonb)
  )
  into v_logistics
  from orders.sale_order_tracking t
  join orders.sale_orders so on so.id = t.sale_order_id
  where (v_start_date is null or so.created_at::date >= v_start_date)
    and (v_end_date is null or so.created_at::date <= v_end_date);

  -- ---------------------------------------------------------------------------
  -- Qualidade de pagamento: chargeback (disputed) e reembolso (refunded)
  -- sobre todas as transações do gateway, escopadas pela data do pedido
  -- ---------------------------------------------------------------------------
  select jsonb_build_object(
    'total_transactions', count(*),
    'paid', count(*) filter (where p.status = 'paid'),
    'pending', count(*) filter (where p.status = 'pending'),
    'refunded', count(*) filter (where p.status = 'refunded'),
    'disputed', count(*) filter (where p.status = 'disputed'),
    'chargeback_rate_pct', round(
      count(*) filter (where p.status = 'disputed')::numeric
        / nullif(count(*), 0) * 100, 2),
    'refund_rate_pct', round(
      count(*) filter (where p.status = 'refunded')::numeric
        / nullif(count(*), 0) * 100, 2)
  )
  into v_payments
  from orders.abacatepay_payments p
  join orders.sale_orders so on so.id = p.sale_order_id
  where (v_start_date is null or so.created_at::date >= v_start_date)
    and (v_end_date is null or so.created_at::date <= v_end_date);

  -- ---------------------------------------------------------------------------
  -- CRM: LTV médio (gasto acumulado por cliente), taxa de recompra,
  -- frequência de compra e intervalo médio entre compras.
  -- Escopado pelo período: considera apenas as compras dentro do intervalo.
  -- ---------------------------------------------------------------------------
  select jsonb_build_object(
    'clients_with_purchase', count(*),
    'repeat_clients', count(*) filter (where c.orders >= 2),
    'repurchase_rate_pct', case when count(*) > 0
      then round(count(*) filter (where c.orders >= 2)::numeric / count(*) * 100, 1)
      else null end,
    'purchase_frequency', case when count(*) > 0
      then round(sum(c.orders)::numeric / count(*), 2)
      else null end,
    'avg_ltv', case when count(*) > 0
      then round(sum(c.revenue) / count(*), 2)
      else null end,
    'avg_days_between_purchases', (
      select round(avg(d.days_between)::numeric, 1)
      from (
        select extract(epoch from
          sold_at - lag(sold_at) over (partition by client_id order by sold_at)
        ) / 86400.0 as days_between
        from orders.v_paid_sales
        where (v_start_date is null or sale_date >= v_start_date)
          and (v_end_date is null or sale_date <= v_end_date)
      ) d
      where d.days_between is not null
    )
  )
  into v_crm
  from (
    select client_id, count(*) as orders, sum(total_amount) as revenue
    from orders.v_paid_sales
    where (v_start_date is null or sale_date >= v_start_date)
      and (v_end_date is null or sale_date <= v_end_date)
    group by client_id
  ) c;

  -- ---------------------------------------------------------------------------
  -- Estoque: cobertura em dias (saldo ÷ média diária de venda dos últimos 30d),
  -- itens zerados com venda recente e itens abaixo do estoque mínimo.
  -- Sempre um retrato do "agora" — não é afetado pelo filtro de período.
  -- ---------------------------------------------------------------------------
  select jsonb_build_object(
    'products_in_stock', (
      select count(*) from inventory.stock_balances where quantity > 0
    ),
    'total_units', (
      select coalesce(round(sum(quantity)), 0) from inventory.stock_balances
    ),
    'below_minimum', (
      select count(*)
      from catalog.products p
      left join inventory.stock_balances sb on sb.product_id = p.id
      where p.is_active and not p.is_deleted and not p.is_service
        and p.minimum_stock > 0
        and coalesce(sb.quantity, 0) < p.minimum_stock
    ),
    'out_of_stock_selling', (
      select count(distinct soi.product_id)
      from orders.sale_order_items soi
      join orders.v_paid_sales ps on ps.sale_order_id = soi.sale_order_id
      left join inventory.stock_balances sb on sb.product_id = soi.product_id
      where ps.sale_date >= current_date - 30
        and coalesce(sb.quantity, 0) <= 0
    ),
    'critical', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', x.product_id,
        'name', x.name,
        'brand', x.brand,
        'stock', x.stock,
        'minimum_stock', x.minimum_stock,
        'units_30d', x.units_30d,
        'daily_avg', x.daily_avg,
        'coverage_days', x.coverage_days
      ) order by x.coverage_days asc nulls last, x.units_30d desc)
      from (
        select
          p.id as product_id,
          coalesce(p.public_name, p.short_name, p.name) as name,
          b.name as brand,
          coalesce(sb.quantity, 0) as stock,
          coalesce(p.minimum_stock, 0) as minimum_stock,
          s.units_30d,
          round(s.units_30d / 30.0, 2) as daily_avg,
          case when s.units_30d > 0
            then round(coalesce(sb.quantity, 0) / (s.units_30d / 30.0), 0)
            else null end as coverage_days
        from catalog.products p
        join (
          select soi.product_id, sum(soi.quantity) as units_30d
          from orders.sale_order_items soi
          join orders.v_paid_sales ps on ps.sale_order_id = soi.sale_order_id
          where ps.sale_date >= current_date - 30
          group by soi.product_id
        ) s on s.product_id = p.id
        left join inventory.stock_balances sb on sb.product_id = p.id
        left join catalog.brands b on b.id = p.brand_id
        where p.is_active and not p.is_deleted and not p.is_service
        order by
          case when s.units_30d > 0
            then coalesce(sb.quantity, 0) / (s.units_30d / 30.0)
            else null end asc nulls last,
          s.units_30d desc
        limit 12
      ) x
    ), '[]'::jsonb)
  )
  into v_stock;

  return jsonb_build_object(
    'generated_at', now(),
    'period', jsonb_build_object(
      'start_date', v_start_date,
      'end_date', v_end_date
    ),
    'totals', v_totals,
    'monthly_series', v_monthly,
    'geo', jsonb_build_object(
      'by_state', v_geo_state,
      'by_city', v_geo_city
    ),
    'logistics', v_logistics,
    'payments_quality', v_payments,
    'crm', v_crm,
    'stock', v_stock
  );
end;
$function$;

revoke all on function orders.get_crm_indicators(text, text) from public;
revoke all on function orders.get_crm_indicators(text, text) from anon;
revoke all on function orders.get_crm_indicators(text, text) from authenticated;
grant execute on function orders.get_crm_indicators(text, text) to service_role;
