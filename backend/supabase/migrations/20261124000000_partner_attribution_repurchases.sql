-- Recompras também contam para o parceiro.
-- Antes, cada cliente (telefone) só podia gerar uma atribuição: a primeira compra paga
-- depois do vínculo com o lead. As recompras sumiam da receita do parceiro e, na tela,
-- o vínculo manual falhava com "client_already_acquired" ou "not_first_paid_sale_after_lead_link".
-- Agora toda venda paga feita enquanto o lead está vinculado ao parceiro é atribuída a ele.
--   1. Tira a constraint única por telefone (fica um índice comum para as buscas).
--   2. process_athlete_acquisition_sale (automática, no pagamento): sem a regra "uma vez por cliente".
--   3. link_sale_to_partner_manual: sem a regra "uma vez por cliente" e sem exigir que seja
--      a primeira compra depois do vínculo. Continua exigindo lead válido na data (ou override).
--   4. get_sale_partner_link_context: mesmas regras da tela de vínculo.
--   5. get_athletes_performance: conversão conta clientes convertidos, não vendas
--      (com recompras, vendas ÷ leads passaria de 100%).
--   6. Atribui as vendas pagas que ficaram de fora e tinham lead válido na data.
-- Mesmas assinaturas e colunas (as permissões continuam as mesmas).

ALTER TABLE contacts.athlete_sale_attributions
  DROP CONSTRAINT IF EXISTS athlete_sale_attributions_phone_unique;

CREATE INDEX IF NOT EXISTS athlete_sale_attributions_phone_idx
  ON contacts.athlete_sale_attributions USING btree (phone);


CREATE OR REPLACE FUNCTION contacts.process_athlete_acquisition_sale(p_sale_order_id text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'orders', 'public'
    AS $$
DECLARE
  v_sale_order_id bigint;
  v_client_id bigint;
  v_phone text;
  v_sale_amount numeric;
  v_sold_at timestamp with time zone;

  v_athlete_lead_id bigint;
  v_athlete_id bigint;

  v_attribution_id bigint;
BEGIN

  IF p_sale_order_id IS NULL
     OR trim(p_sale_order_id) = '' THEN
    RAISE EXCEPTION 'sale_order_id é obrigatório';
  END IF;

  v_sale_order_id := p_sale_order_id::bigint;


  -- Venda já atribuída (idempotência)
  SELECT id
  INTO v_attribution_id
  FROM contacts.athlete_sale_attributions
  WHERE sale_order_id = v_sale_order_id
  LIMIT 1;

  IF v_attribution_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'attributed', true,
      'already_processed', true,
      'reason', 'sale_already_attributed',
      'attribution_id', v_attribution_id,
      'sale_order_id', v_sale_order_id
    );
  END IF;


  -- Venda paga
  SELECT
    vps.client_id,
    regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g'),
    COALESCE(vps.total_amount, 0),
    vps.sold_at
  INTO
    v_client_id,
    v_phone,
    v_sale_amount,
    v_sold_at
  FROM orders.v_paid_sales vps
  INNER JOIN contacts.clients c
    ON c.id = vps.client_id
  WHERE vps.sale_order_id = v_sale_order_id
  LIMIT 1;

  IF v_client_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'attributed', false,
      'already_processed', false,
      'reason', 'paid_sale_not_found',
      'sale_order_id', v_sale_order_id
    );
  END IF;

  IF v_phone IS NULL OR v_phone = '' THEN
    RETURN jsonb_build_object(
      'success', true,
      'attributed', false,
      'already_processed', false,
      'reason', 'client_without_phone',
      'sale_order_id', v_sale_order_id,
      'client_id', v_client_id
    );
  END IF;


  -- Lock por telefone: duas vendas do mesmo cliente processadas ao mesmo tempo
  PERFORM pg_advisory_xact_lock(hashtextextended(v_phone, 0));


  -- Vínculo válido no momento da venda (recompras também contam)
  SELECT
    al.id,
    al.athlete_id
  INTO
    v_athlete_lead_id,
    v_athlete_id
  FROM contacts.athlete_leads al
  WHERE regexp_replace(COALESCE(al.phone, ''), '[^0-9]', '', 'g') = v_phone
    AND al.created_at <= v_sold_at
    AND (
      al.ended_at IS NULL
      OR al.ended_at > v_sold_at
    )
  ORDER BY al.created_at DESC
  LIMIT 1;

  IF v_athlete_lead_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'attributed', false,
      'already_processed', false,
      'reason', 'athlete_link_not_found',
      'sale_order_id', v_sale_order_id,
      'client_id', v_client_id,
      'phone', v_phone
    );
  END IF;


  INSERT INTO contacts.athlete_sale_attributions (
    athlete_id,
    athlete_lead_id,
    sale_order_id,
    client_id,
    phone,
    sale_amount,
    sold_at
  )
  VALUES (
    v_athlete_id,
    v_athlete_lead_id,
    v_sale_order_id,
    v_client_id,
    v_phone,
    v_sale_amount,
    v_sold_at
  )
  RETURNING id
  INTO v_attribution_id;


  RETURN jsonb_build_object(
    'success', true,
    'attributed', true,
    'already_processed', false,
    'reason', 'athlete_lead_sale',
    'attribution_id', v_attribution_id,
    'sale_order_id', v_sale_order_id,
    'client_id', v_client_id,
    'phone', v_phone,
    'athlete_id', v_athlete_id,
    'athlete_lead_id', v_athlete_lead_id,
    'sale_amount', v_sale_amount,
    'sold_at', v_sold_at
  );

EXCEPTION

  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', true,
      'attributed', false,
      'already_processed', true,
      'reason', 'attribution_already_exists',
      'sale_order_id', v_sale_order_id
    );

  WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'sale_order_id inválido';

END;
$$;


CREATE OR REPLACE FUNCTION contacts.link_sale_to_partner_manual(p_sale_order_id text, p_partner_id text, p_notes text DEFAULT NULL::text, p_override boolean DEFAULT false, p_override_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'orders', 'public'
    AS $$
DECLARE
  v_sale_order_id bigint;
  v_partner_id bigint;

  v_override boolean := COALESCE(p_override, false);
  v_override_reason text;

  v_client_id bigint;
  v_phone text;
  v_sale_amount numeric;
  v_sold_at timestamptz;

  v_partner_name text;
  v_profile_type contacts.athlete_profile_type;

  v_lead contacts.athlete_leads%ROWTYPE;

  v_existing_attribution_id bigint;
  v_existing_partner_id bigint;

  v_attribution_id bigint;
  v_attribution_type text;

BEGIN

  -- 1. Override
  v_override_reason := NULLIF(BTRIM(COALESCE(p_override_reason, '')), '');

  IF v_override
     AND v_override_reason IS NULL
  THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'override_reason_required',
      'attribution_type', 'manual_override'
    );
  END IF;


  -- 2. IDs
  BEGIN
    v_sale_order_id := BTRIM(p_sale_order_id)::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,
        'reason', 'invalid_sale_order_id'
      );
  END;

  BEGIN
    v_partner_id := BTRIM(p_partner_id)::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,
        'reason', 'invalid_partner_id'
      );
  END;


  -- 3. Parceiro
  SELECT
    a.name,
    a.profile_type
  INTO
    v_partner_name,
    v_profile_type
  FROM contacts.athletes a
  WHERE a.id = v_partner_id
    AND a.is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'partner_not_found_or_inactive',
      'partner_id', v_partner_id
    );
  END IF;


  -- 4. Venda paga
  SELECT
    ps.client_id,
    regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g'),
    ps.total_amount,
    ps.sold_at
  INTO
    v_client_id,
    v_phone,
    v_sale_amount,
    v_sold_at
  FROM orders.v_paid_sales ps
  INNER JOIN contacts.clients c
    ON c.id = ps.client_id
  WHERE ps.sale_order_id = v_sale_order_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'paid_sale_not_found',
      'sale_order_id', v_sale_order_id
    );
  END IF;


  -- 5. Telefone
  IF v_phone IS NULL OR v_phone = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'client_without_phone',
      'sale_order_id', v_sale_order_id,
      'client_id', v_client_id
    );
  END IF;


  -- 6. Lock
  PERFORM pg_advisory_xact_lock(hashtextextended(v_phone, 0));


  -- 7. Venda já vinculada
  SELECT
    asa.id,
    asa.athlete_id
  INTO
    v_existing_attribution_id,
    v_existing_partner_id
  FROM contacts.athlete_sale_attributions asa
  WHERE asa.sale_order_id = v_sale_order_id
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', true,
      'linked', false,
      'already_linked', true,
      'reason', 'sale_already_linked',
      'sale_order_id', v_sale_order_id,
      'partner_id', v_existing_partner_id,
      'attribution_id', v_existing_attribution_id
    );
  END IF;


  -- 8. Lead do cliente com esse parceiro
  IF v_override = false THEN

    -- Fluxo normal: o lead precisava estar vinculado ao parceiro na data da venda.
    -- Recompras também contam.
    SELECT al.*
    INTO v_lead
    FROM contacts.athlete_leads al
    WHERE al.athlete_id = v_partner_id
      AND regexp_replace(COALESCE(al.phone, ''), '[^0-9]', '', 'g') = v_phone
      AND al.created_at <= v_sold_at
      AND (
        al.ended_at IS NULL
        OR al.ended_at > v_sold_at
      )
    ORDER BY
      al.created_at DESC,
      al.id DESC
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,
        'reason', 'lead_not_linked_to_partner_at_sale_time',
        'sale_order_id', v_sale_order_id,
        'partner_id', v_partner_id,
        'phone', v_phone
      );
    END IF;

  ELSE

    -- Override: não exige lead nem janela temporal; guarda o lead se houver.
    SELECT al.*
    INTO v_lead
    FROM contacts.athlete_leads al
    WHERE al.athlete_id = v_partner_id
      AND regexp_replace(COALESCE(al.phone, ''), '[^0-9]', '', 'g') = v_phone
    ORDER BY
      al.is_active DESC,
      al.created_at DESC,
      al.id DESC
    LIMIT 1;

  END IF;


  -- 9. Tipo
  v_attribution_type :=
    CASE
      WHEN v_override THEN 'manual_override'
      ELSE 'manual'
    END;


  -- 10. Salva
  INSERT INTO contacts.athlete_sale_attributions (
    athlete_id,
    athlete_lead_id,
    sale_order_id,
    client_id,
    phone,
    sale_amount,
    sold_at,
    attribution_source,
    attribution_type,
    notes,
    override_reason
  )
  VALUES (
    v_partner_id,
    v_lead.id,
    v_sale_order_id,
    v_client_id,
    v_phone,
    v_sale_amount,
    v_sold_at,
    'manual',
    v_attribution_type,
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''),
    CASE WHEN v_override THEN v_override_reason ELSE NULL END
  )
  RETURNING id
  INTO v_attribution_id;


  -- 11. Retorno
  RETURN jsonb_build_object(
    'success', true,
    'linked', true,
    'already_linked', false,
    'reason',
      CASE
        WHEN v_override THEN 'manual_override_created'
        ELSE 'manual_acquisition_link_created'
      END,
    'attribution_type', v_attribution_type,
    'attribution_id', v_attribution_id,
    'sale_order_id', v_sale_order_id,
    'client_id', v_client_id,
    'phone', v_phone,
    'partner_id', v_partner_id,
    'partner_name', v_partner_name,
    'profile_type', v_profile_type::text,
    'athlete_lead_id', v_lead.id,
    'had_partner_lead', (v_lead.id IS NOT NULL),
    'sale_amount', v_sale_amount,
    'sold_at', v_sold_at,
    'attribution_source', 'manual',
    'override', v_override,
    'override_reason', CASE WHEN v_override THEN v_override_reason ELSE NULL END
  );

EXCEPTION

  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'attribution_conflict'
    );

END;
$$;


CREATE OR REPLACE FUNCTION contacts.get_sale_partner_link_context(p_sale_order_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'orders', 'public'
    AS $$
DECLARE
  v_sale_order_id bigint;

  v_client_id bigint;
  v_client_name text;
  v_phone text;

  v_sale_amount numeric;
  v_sold_at timestamptz;

  v_attribution_id bigint;
  v_existing_partner_id bigint;
  v_existing_partner_name text;
  v_existing_profile_type text;
  v_existing_source text;

  v_candidates jsonb;
BEGIN

  -- 1. Valida ID
  BEGIN
    v_sale_order_id := trim(p_sale_order_id)::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_sale_order_id'
      );
  END;


  -- 2. Venda existe?
  SELECT
    so.client_id,
    c.full_name,
    regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g')
  INTO
    v_client_id,
    v_client_name,
    v_phone
  FROM orders.sale_orders so
  INNER JOIN contacts.clients c
    ON c.id = so.client_id
  WHERE so.id = v_sale_order_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'sale_not_found',
      'sale_order_id', v_sale_order_id
    );
  END IF;


  -- 3. Venda já tem parceiro?
  SELECT
    asa.id,
    asa.athlete_id,
    a.name,
    a.profile_type::text,
    asa.attribution_source
  INTO
    v_attribution_id,
    v_existing_partner_id,
    v_existing_partner_name,
    v_existing_profile_type,
    v_existing_source
  FROM contacts.athlete_sale_attributions asa
  INNER JOIN contacts.athletes a
    ON a.id = asa.athlete_id
  WHERE asa.sale_order_id = v_sale_order_id
  LIMIT 1;


  -- 4. Dados da venda paga
  SELECT
    ps.total_amount,
    ps.sold_at
  INTO
    v_sale_amount,
    v_sold_at
  FROM orders.v_paid_sales ps
  WHERE ps.sale_order_id = v_sale_order_id;


  -- 5. Já vinculada
  IF v_attribution_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'sale_order_id', v_sale_order_id,
      'client', jsonb_build_object('id', v_client_id, 'name', v_client_name, 'phone', v_phone),
      'sale', jsonb_build_object('amount', v_sale_amount, 'sold_at', v_sold_at, 'is_paid', v_sold_at IS NOT NULL),
      'already_linked', true,
      'can_link', false,
      'reason', 'sale_already_linked',
      'attribution', jsonb_build_object('id', v_attribution_id, 'source', v_existing_source),
      'partner', jsonb_build_object(
        'id', v_existing_partner_id,
        'name', v_existing_partner_name,
        'profile_type', v_existing_profile_type
      ),
      'eligible_partners', '[]'::jsonb
    );
  END IF;


  -- 6. Venda precisa estar paga
  IF v_sold_at IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'sale_order_id', v_sale_order_id,
      'client', jsonb_build_object('id', v_client_id, 'name', v_client_name, 'phone', v_phone),
      'sale', jsonb_build_object('amount', NULL, 'sold_at', NULL, 'is_paid', false),
      'already_linked', false,
      'can_link', false,
      'reason', 'sale_not_paid',
      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );
  END IF;


  -- 7. Cliente precisa ter telefone
  IF v_phone IS NULL OR v_phone = '' THEN
    RETURN jsonb_build_object(
      'success', true,
      'sale_order_id', v_sale_order_id,
      'client', jsonb_build_object('id', v_client_id, 'name', v_client_name, 'phone', NULL),
      'sale', jsonb_build_object('amount', v_sale_amount, 'sold_at', v_sold_at, 'is_paid', true),
      'already_linked', false,
      'can_link', false,
      'reason', 'client_without_phone',
      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );
  END IF;


  -- 8. Parceiros elegíveis: parceiro ativo com lead desse telefone válido na data
  -- da venda. Recompras também contam.
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'partner_id', candidate.partner_id,
          'partner_name', candidate.partner_name,
          'profile_type', candidate.profile_type,
          'product_brands', candidate.product_brands,
          'athlete_lead_id', candidate.athlete_lead_id,
          'lead_created_at', candidate.lead_created_at
        )
        ORDER BY candidate.partner_name
      ),
      '[]'::jsonb
    )
  INTO v_candidates
  FROM (
    SELECT DISTINCT ON (a.id)
      a.id AS partner_id,
      a.name AS partner_name,
      a.profile_type::text AS profile_type,
      a.product_brands,
      al.id AS athlete_lead_id,
      al.created_at AS lead_created_at
    FROM contacts.athlete_leads al
    INNER JOIN contacts.athletes a
      ON a.id = al.athlete_id
    WHERE a.is_active = true
      AND regexp_replace(COALESCE(al.phone, ''), '[^0-9]', '', 'g') = v_phone
      AND al.created_at <= v_sold_at
      AND (
        al.ended_at IS NULL
        OR al.ended_at > v_sold_at
      )
    ORDER BY
      a.id,
      al.created_at DESC
  ) candidate;


  -- 9. Nenhum parceiro elegível
  IF jsonb_array_length(v_candidates) = 0 THEN
    RETURN jsonb_build_object(
      'success', true,
      'sale_order_id', v_sale_order_id,
      'client', jsonb_build_object('id', v_client_id, 'name', v_client_name, 'phone', v_phone),
      'sale', jsonb_build_object('amount', v_sale_amount, 'sold_at', v_sold_at, 'is_paid', true),
      'already_linked', false,
      'can_link', false,
      'reason', 'no_eligible_partner_for_sale',
      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );
  END IF;


  -- 10. Pode vincular
  RETURN jsonb_build_object(
    'success', true,
    'sale_order_id', v_sale_order_id,
    'client', jsonb_build_object('id', v_client_id, 'name', v_client_name, 'phone', v_phone),
    'sale', jsonb_build_object('amount', v_sale_amount, 'sold_at', v_sold_at, 'is_paid', true),
    'already_linked', false,
    'can_link', true,
    'reason', 'eligible_partner_found',
    'partner', NULL,
    'eligible_partners', v_candidates
  );

END;
$$;


CREATE OR REPLACE FUNCTION contacts.get_athletes_performance() RETURNS TABLE(athlete_id bigint, athlete_name text, profile_type contacts.athlete_profile_type, product_brands text[], leads_count bigint, acquisition_sales_count bigint, conversion_rate numeric, acquisition_sales_amount numeric)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  WITH leads AS (
    SELECT
      al.athlete_id,
      COUNT(DISTINCT regexp_replace(COALESCE(al.phone, ''), '[^0-9]', '', 'g')) AS leads_count
    FROM contacts.athlete_leads al
    GROUP BY al.athlete_id
  ),

  acquisitions AS (
    SELECT
      asa.athlete_id,
      COUNT(*)::bigint AS acquisition_sales_count,
      -- Conversão é por cliente: recompras não contam duas vezes.
      COUNT(DISTINCT asa.phone)::bigint AS converted_clients,
      COALESCE(SUM(asa.sale_amount), 0) AS acquisition_sales_amount
    FROM contacts.athlete_sale_attributions asa
    GROUP BY asa.athlete_id
  )

  SELECT
    a.id AS athlete_id,
    a.name AS athlete_name,
    a.profile_type,
    a.product_brands,
    COALESCE(l.leads_count, 0) AS leads_count,
    COALESCE(ac.acquisition_sales_count, 0) AS acquisition_sales_count,
    CASE
      WHEN COALESCE(l.leads_count, 0) = 0 THEN 0::numeric
      ELSE ROUND((COALESCE(ac.converted_clients, 0)::numeric / l.leads_count::numeric) * 100, 2)
    END AS conversion_rate,
    COALESCE(ac.acquisition_sales_amount, 0) AS acquisition_sales_amount
  FROM contacts.athletes a
  LEFT JOIN leads l
    ON l.athlete_id = a.id
  LEFT JOIN acquisitions ac
    ON ac.athlete_id = a.id
  WHERE a.is_active = true
  ORDER BY
    acquisition_sales_amount DESC,
    athlete_name ASC;
$$;


-- Vendas pagas que ficaram de fora (recompras e as que o automático não pegou),
-- com lead válido na data. A função ignora as que não têm vínculo.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT ps.sale_order_id
      FROM orders.v_paid_sales ps
     WHERE NOT EXISTS (
             SELECT 1 FROM contacts.athlete_sale_attributions asa
              WHERE asa.sale_order_id = ps.sale_order_id
           )
     ORDER BY ps.sold_at, ps.sale_order_id
  LOOP
    PERFORM contacts.process_athlete_acquisition_sale(r.sale_order_id::text);
  END LOOP;
END;
$$;
