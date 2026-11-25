-- Parceiros: site/anúncios/afiliado sem permuta obrigatória e ciclo mensal da permuta.

CREATE OR REPLACE FUNCTION contacts.create_partner_with_products_1(p_name text, p_profile_type text, p_product_brands jsonb, p_barter_total_cost numeric, p_product_received_date date, p_sponsorship_expiration_date date, p_items jsonb, p_user_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'contacts', 'catalog', 'inventory', 'sessions_hub', 'public'
AS $function$
DECLARE

  -- =========================================================
  -- PARCEIRO
  -- =========================================================

  v_name text;

  v_profile_type contacts.athlete_profile_type;

  -- Site, anúncios e afiliado: parceiro orgânico, sem permuta nem produtos.
  v_organic boolean := false;

  v_product_brands_json jsonb;

  v_product_brands text[] :=
    ARRAY[]::text[];

  v_athlete_id bigint;


  -- =========================================================
  -- ACORDO
  -- =========================================================

  v_agreement_id bigint;


  -- =========================================================
  -- PAGAMENTO
  -- =========================================================

  v_payment_result jsonb;

  v_payment_id bigint;


  -- =========================================================
  -- VALORES
  -- =========================================================

  v_total_products_cost numeric(12,2);

  v_remaining_balance numeric(12,2);

  v_agreement_status text;


  -- =========================================================
  -- ERRO CONTROLADO
  -- =========================================================

  v_failure_reason text;

  v_failure_payload jsonb;

BEGIN


  -- =========================================================
  -- 1. VALIDA NOME
  -- =========================================================

  v_name :=
    NULLIF(
      BTRIM(
        COALESCE(
          p_name,
          ''
        )
      ),
      ''
    );


  IF v_name IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'name_required',
      'message', 'O nome do parceiro é obrigatório.'
    );

  END IF;


  -- =========================================================
  -- 2. VALIDA PROFILE TYPE
  -- =========================================================

  BEGIN

    v_profile_type :=
      LOWER(
        BTRIM(
          COALESCE(
            p_profile_type,
            ''
          )
        )
      )::contacts.athlete_profile_type;

  EXCEPTION

    WHEN OTHERS THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_profile_type',
        'message', 'O tipo de parceiro informado é inválido.'
      );

  END;


  -- =========================================================
  -- 3. VALIDA VALOR TOTAL DA PERMUTA
  -- =========================================================

  v_organic :=
    v_profile_type::text IN ('site', 'ads', 'affiliate')
    AND COALESCE(p_barter_total_cost, 0) = 0
    AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items END), 0) = 0;

  IF NOT v_organic
     AND (p_barter_total_cost IS NULL
     OR p_barter_total_cost <= 0)
  THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_barter_total_cost',
      'message', 'O valor total da permuta deve ser maior que zero.'
    );

  END IF;


  -- =========================================================
  -- 4. VALIDA DATA DE RETIRADA DOS PRODUTOS
  -- =========================================================

  IF NOT v_organic AND p_product_received_date IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'product_received_date_required',
      'message', 'A data de retirada dos produtos é obrigatória.'
    );

  END IF;


  -- =========================================================
  -- 5. VALIDA DATA DE VENCIMENTO
  -- =========================================================

  IF NOT v_organic AND p_sponsorship_expiration_date IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'sponsorship_expiration_date_required',
      'message', 'A data de vencimento do patrocínio é obrigatória.'
    );

  END IF;


  -- =========================================================
  -- 6. VALIDA PERÍODO
  --
  -- Vencimento não pode acontecer antes da retirada.
  -- =========================================================

  IF p_sponsorship_expiration_date
       < p_product_received_date
  THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_sponsorship_period',
      'message', 'A data de vencimento não pode ser anterior à data de retirada dos produtos.',
      'product_received_date', p_product_received_date,
      'sponsorship_expiration_date', p_sponsorship_expiration_date
    );

  END IF;


  -- =========================================================
  -- 7. VALIDA MARCAS
  -- =========================================================

  v_product_brands_json :=
    COALESCE(
      p_product_brands,
      '[]'::jsonb
    );


  IF jsonb_typeof(v_product_brands_json) <> 'array' THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_product_brands',
      'message', 'A lista de marcas é inválida.'
    );

  END IF;


  -- =========================================================
  -- Todas as marcas precisam ser strings
  -- =========================================================

  IF EXISTS (

    SELECT 1

    FROM jsonb_array_elements(
      v_product_brands_json
    ) x(value)

    WHERE jsonb_typeof(
      x.value
    ) <> 'string'

  ) THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_product_brands',
      'message', 'Todas as marcas precisam ser valores de texto.'
    );

  END IF;


  -- =========================================================
  -- Converte:
  --
  -- ["Pharmacom", "Cooper Pharma"]
  --
  -- para:
  --
  -- text[]
  -- =========================================================

  SELECT
    COALESCE(
      array_agg(
        x.brand
        ORDER BY x.brand
      ),
      ARRAY[]::text[]
    )

  INTO
    v_product_brands

  FROM (

    SELECT DISTINCT
      BTRIM(value) AS brand

    FROM jsonb_array_elements_text(
      v_product_brands_json
    )

    WHERE NULLIF(
      BTRIM(value),
      ''
    ) IS NOT NULL

  ) x;


  -- =========================================================
  -- 7b. PARCEIRO ORGÂNICO (site, anúncios, afiliado)
  --
  -- Sem permuta: não cria acordo nem pagamento em produtos.
  -- =========================================================

  IF v_organic THEN

    INSERT INTO contacts.athletes (
      name,
      profile_type,
      product_brands,
      barter_total_cost,
      sponsorship_expiration_date,
      is_active
    )
    VALUES (
      v_name,
      v_profile_type,
      v_product_brands,
      0,
      NULL,
      true
    )
    RETURNING id
    INTO v_athlete_id;

    RETURN jsonb_build_object(
      'success', true,
      'reason', 'partner_created_without_agreement',
      'message', 'Parceiro cadastrado sem permuta.',
      'athlete_id', v_athlete_id,
      'partner_id', v_athlete_id,
      'name', v_name,
      'profile_type', v_profile_type::text,
      'agreement_id', NULL,
      'payment_id', NULL,
      'barter_total_cost', 0,
      'total_products_cost', 0,
      'remaining_balance', 0,
      'items_count', 0
    );

  END IF;


  -- =========================================================
  -- 8. VALIDA ITEMS
  -- =========================================================

  IF p_items IS NULL
     OR jsonb_typeof(p_items) <> 'array'
  THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_items_json',
      'message', 'A lista de produtos é inválida.'
    );

  END IF;


  IF jsonb_array_length(p_items) = 0 THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'items_required',
      'message', 'Selecione pelo menos um produto.'
    );

  END IF;


  -- =========================================================
  -- 9. CRIA PARCEIRO
  --
  -- sponsorship_expiration_date continua sendo salvo também
  -- em contacts.athletes por compatibilidade com o sistema.
  -- =========================================================

  BEGIN

    INSERT INTO contacts.athletes (
      name,
      profile_type,
      product_brands,
      barter_total_cost,
      sponsorship_expiration_date,
      is_active
    )
    VALUES (
      v_name,
      v_profile_type,
      v_product_brands,
      ROUND(
        p_barter_total_cost,
        2
      ),
      p_sponsorship_expiration_date,
      true
    )

    RETURNING id
    INTO v_athlete_id;


  EXCEPTION

    WHEN OTHERS THEN

      v_failure_reason :=
        'partner_creation_failed';

      v_failure_payload :=
        jsonb_build_object(
          'success', false,
          'reason', 'partner_creation_failed',
          'message', 'Não foi possível criar o parceiro.'
        );

      RAISE EXCEPTION
        USING
          ERRCODE = 'P0001',
          MESSAGE = 'atomic_partner_creation_failed';

  END;


  -- =========================================================
  -- 10. CRIA ACORDO
  --
  -- IMPORTANTE:
  --
  -- starts_at
  --   = dia em que recebeu os produtos
  --
  -- ends_at
  --   = vencimento do patrocínio
  --
  -- NÃO usamos mais CURRENT_DATE para starts_at.
  -- =========================================================

  BEGIN

    INSERT INTO contacts.partner_agreements (
      partner_id,
      total_amount,
      starts_at,
      ends_at,
      status,
      notes
    )
    VALUES (
      v_athlete_id,

      ROUND(
        p_barter_total_cost,
        2
      ),

      p_product_received_date,

      p_sponsorship_expiration_date,

      'active',

      'Acordo criado automaticamente na criação do parceiro'
    )

    RETURNING id
    INTO v_agreement_id;


  EXCEPTION

    WHEN OTHERS THEN

      v_failure_reason :=
        'agreement_creation_failed';

      v_failure_payload :=
        jsonb_build_object(
          'success', false,
          'reason', 'agreement_creation_failed',
          'message', 'Não foi possível criar o acordo do parceiro.'
        );

      RAISE EXCEPTION
        USING
          ERRCODE = 'P0001',
          MESSAGE = 'atomic_agreement_creation_failed';

  END;


  -- =========================================================
  -- 11. CRIA PAGAMENTO EM PRODUTOS
  --
  -- A create_partner_product_payment já cuida de:
  --
  -- - validação dos produtos
  -- - produtos repetidos
  -- - quantidades
  -- - cost_price
  -- - estoque
  -- - locks
  -- - partner_payments
  -- - partner_payment_items
  -- - stock_movements
  -- - reference_type partner_product_payment
  -- - baixa stock_balances
  -- =========================================================

  v_payment_result :=
    contacts.create_partner_product_payment(

      v_agreement_id::text,

      v_athlete_id::text,

      p_items::text,

      'Pagamento inicial em produtos na criação do parceiro',

      NULLIF(
        BTRIM(
          COALESCE(
            p_user_id,
            ''
          )
        ),
        ''
      )

    );


  -- =========================================================
  -- 12. SE PAGAMENTO FALHAR, ROLLBACK DE TUDO
  -- =========================================================

  IF COALESCE(
       (
         v_payment_result
           ->> 'success'
       )::boolean,
       false
     ) <> true
  THEN

    v_failure_reason :=
      COALESCE(
        NULLIF(
          v_payment_result
            ->> 'reason',
          ''
        ),
        'partner_product_payment_failed'
      );


    -- Guarda retorno completo do erro.
    -- Assim conseguimos retornar product_id,
    -- available_quantity etc. quando existirem.
    v_failure_payload :=
      v_payment_result;


    RAISE EXCEPTION
      USING
        ERRCODE = 'P0001',
        MESSAGE = 'atomic_product_payment_failed';

  END IF;


  -- =========================================================
  -- 13. EXTRAI PAYMENT ID
  -- =========================================================

  v_payment_id :=
    (
      v_payment_result
        ->> 'payment_id'
    )::bigint;


  -- =========================================================
  -- 14. CUSTO REAL TOTAL DOS PRODUTOS
  -- =========================================================

  v_total_products_cost :=
    ROUND(
      COALESCE(
        (
          v_payment_result
            -> 'agreement'
            ->> 'payment_amount'
        )::numeric,
        0
      ),
      2
    );


  -- =========================================================
  -- 15. SALDO RESTANTE
  -- =========================================================

  v_remaining_balance :=
    ROUND(
      COALESCE(
        (
          v_payment_result
            -> 'agreement'
            ->> 'balance_after'
        )::numeric,
        0
      ),
      2
    );


  -- =========================================================
  -- 16. STATUS DO ACORDO
  -- =========================================================

  v_agreement_status :=
    COALESCE(

      v_payment_result
        -> 'agreement'
        ->> 'status',

      CASE

        WHEN v_remaining_balance = 0
          THEN 'completed'

        ELSE 'active'

      END

    );


  -- =========================================================
  -- 17. RETORNO DE SUCESSO
  -- =========================================================

  RETURN jsonb_build_object(

    'success',
      true,

    'reason',
      'partner_with_products_created',


    -- Parceiro
    'athlete_id',
      v_athlete_id,

    'partner_id',
      v_athlete_id,

    'name',
      v_name,

    'profile_type',
      v_profile_type::text,


    -- Acordo
    'agreement_id',
      v_agreement_id,

    'agreement_status',
      v_agreement_status,


    -- NOVAS DATAS
    'product_received_date',
      p_product_received_date,

    'sponsorship_expiration_date',
      p_sponsorship_expiration_date,


    -- Pagamento
    'payment_id',
      v_payment_id,


    -- Marcas
    'product_brands',
      to_jsonb(
        v_product_brands
      ),


    -- Valores
    'barter_total_cost',
      ROUND(
        p_barter_total_cost,
        2
      ),

    'total_products_cost',
      v_total_products_cost,

    'remaining_balance',
      v_remaining_balance,


    -- Produtos
    'items',
      COALESCE(
        v_payment_result
          -> 'items',
        '[]'::jsonb
      ),

    'items_count',
      COALESCE(
        (
          v_payment_result
            ->> 'items_count'
        )::integer,
        0
      ),


    -- Estoque
    'stock_updated',
      COALESCE(
        (
          v_payment_result
            ->> 'stock_updated'
        )::boolean,
        false
      ),

    'stock_movement_type',
      v_payment_result
        ->> 'stock_movement_type',

    'stock_reference_type',
      v_payment_result
        ->> 'stock_reference_type'

  );


EXCEPTION


  -- =========================================================
  -- ERROS CONTROLADOS
  --
  -- Ao entrar aqui, tudo feito dentro da função é revertido:
  --
  -- parceiro
  -- acordo
  -- pagamento
  -- itens
  -- movimentação
  -- estoque
  -- =========================================================

  WHEN SQLSTATE 'P0001' THEN

    RETURN COALESCE(

      v_failure_payload,

      jsonb_build_object(
        'success', false,
        'reason',
          COALESCE(
            v_failure_reason,
            'atomic_operation_failed'
          ),
        'message',
          'Não foi possível concluir a criação do parceiro.'
      )

    );


  -- =========================================================
  -- ERRO NÃO PREVISTO
  -- =========================================================

  WHEN OTHERS THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'unexpected_error',
      'message', 'Não foi possível concluir a criação do parceiro.'
    );


END;
$function$;

CREATE OR REPLACE FUNCTION contacts.update_partner_with_products_1(p_partner_id text, p_name text, p_product_brands jsonb, p_barter_total_cost numeric, p_product_received_date date, p_sponsorship_expiration_date date, p_new_items jsonb DEFAULT '[]'::jsonb, p_user_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'contacts', 'catalog', 'inventory', 'sessions_hub', 'public'
AS $function$
DECLARE

  -- Parceiro
  v_partner_id bigint;

  -- Site, anúncios e afiliado sem valor nem produtos: só atualiza o cadastro.
  v_organic boolean := false;
  v_name text;
  v_product_brands_json jsonb;
  v_product_brands text[] := ARRAY[]::text[];

  -- Acordo
  v_agreement_id bigint;
  v_agreement_exists boolean := false;
  v_active_agreements_count bigint := 0;

  v_paid_before numeric(12,2) := 0;
  v_remaining_before numeric(12,2) := 0;
  v_remaining_balance numeric(12,2) := 0;
  v_agreement_status text := 'active';

  -- Novos produtos
  v_new_items jsonb;
  v_has_new_items boolean := false;

  -- Pagamento
  v_payment_result jsonb;
  v_payment_id bigint := NULL;
  v_total_new_products_cost numeric(12,2) := 0;

  -- Erros controlados
  v_failure_reason text;
  v_failure_message text;
  v_failure_payload jsonb;
  v_child_reason text;

BEGIN

  -- =========================================================
  -- 1. VALIDA PARTNER ID
  -- =========================================================

  BEGIN

    v_partner_id :=
      NULLIF(
        BTRIM(
          COALESCE(
            p_partner_id,
            ''
          )
        ),
        ''
      )::bigint;

  EXCEPTION
    WHEN OTHERS THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'partner_not_found',
        'message', 'Parceiro não encontrado.'
      );

  END;


  IF v_partner_id IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_not_found',
      'message', 'Parceiro não encontrado.'
    );

  END IF;


  -- =========================================================
  -- 2. VALIDA NOME
  -- =========================================================

  v_name :=
    NULLIF(
      BTRIM(
        COALESCE(
          p_name,
          ''
        )
      ),
      ''
    );


  IF v_name IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'name_required',
      'message', 'O nome do parceiro é obrigatório.'
    );

  END IF;


  -- =========================================================
  -- 3. VALIDA VALOR DA PERMUTA
  -- =========================================================

  SELECT
    a.profile_type::text IN ('site', 'ads', 'affiliate')
    AND COALESCE(p_barter_total_cost, 0) = 0
    AND COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(p_new_items) = 'array' THEN p_new_items END), 0) = 0
  INTO v_organic
  FROM contacts.athletes a
  WHERE a.id = v_partner_id;

  v_organic := COALESCE(v_organic, false);

  IF NOT v_organic
     AND (p_barter_total_cost IS NULL
     OR p_barter_total_cost <= 0)
  THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_barter_total_cost',
      'message', 'O valor da permuta deve ser maior que zero.'
    );

  END IF;


  -- =========================================================
  -- 4. VALIDA DATA DE RETIRADA
  -- =========================================================

  IF NOT v_organic AND p_product_received_date IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'product_received_date_required',
      'message', 'A data de retirada dos produtos é obrigatória.'
    );

  END IF;


  -- =========================================================
  -- 5. VALIDA DATA DE VENCIMENTO
  -- =========================================================

  IF NOT v_organic AND p_sponsorship_expiration_date IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'sponsorship_expiration_date_required',
      'message', 'A data de vencimento do patrocínio é obrigatória.'
    );

  END IF;


  -- =========================================================
  -- 6. VALIDA PERÍODO
  -- =========================================================

  IF p_sponsorship_expiration_date
       < p_product_received_date
  THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_sponsorship_period',
      'message', 'A data de vencimento não pode ser anterior à data de retirada dos produtos.',
      'product_received_date', p_product_received_date,
      'sponsorship_expiration_date', p_sponsorship_expiration_date
    );

  END IF;


  -- =========================================================
  -- 7. VALIDA MARCAS
  -- =========================================================

  v_product_brands_json :=
    COALESCE(
      p_product_brands,
      '[]'::jsonb
    );


  IF jsonb_typeof(v_product_brands_json) <> 'array' THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_product_brands',
      'message', 'A lista de marcas é inválida.'
    );

  END IF;


  -- Todas precisam ser strings
  IF EXISTS (

    SELECT 1

    FROM jsonb_array_elements(
      v_product_brands_json
    ) x(value)

    WHERE jsonb_typeof(x.value) <> 'string'

  ) THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_product_brands',
      'message', 'A lista de marcas é inválida.'
    );

  END IF;


  -- JSON array -> text[]
  SELECT
    COALESCE(
      array_agg(
        x.brand
        ORDER BY x.brand
      ),
      ARRAY[]::text[]
    )
  INTO
    v_product_brands
  FROM (

    SELECT DISTINCT
      BTRIM(value) AS brand

    FROM jsonb_array_elements_text(
      v_product_brands_json
    )

    WHERE NULLIF(
      BTRIM(value),
      ''
    ) IS NOT NULL

  ) x;


  -- =========================================================
  -- 8. VALIDA NOVOS PRODUTOS
  --
  -- [] é permitido porque pode editar apenas:
  --
  -- nome
  -- marcas
  -- valor
  -- data retirada
  -- data vencimento
  -- =========================================================

  v_new_items :=
    COALESCE(
      p_new_items,
      '[]'::jsonb
    );


  IF jsonb_typeof(v_new_items) <> 'array' THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'invalid_items_json',
      'message', 'A lista de novos produtos é inválida.'
    );

  END IF;


  v_has_new_items :=
    jsonb_array_length(v_new_items) > 0;


  -- =========================================================
  -- 9. TRAVA O PARCEIRO
  -- =========================================================

  PERFORM 1
  FROM contacts.athletes a
  WHERE a.id = v_partner_id
    AND COALESCE(a.is_active, true) = true
  FOR UPDATE;


  IF NOT FOUND THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_not_found',
      'message', 'Parceiro não encontrado ou inativo.'
    );

  END IF;


  -- =========================================================
  -- 9b. PARCEIRO ORGÂNICO: só o cadastro, sem mexer em acordos
  -- =========================================================

  IF v_organic THEN

    UPDATE contacts.athletes
    SET
      name = v_name,
      product_brands = v_product_brands,
      barter_total_cost = 0,
      sponsorship_expiration_date = NULL,
      updated_at = now()
    WHERE id = v_partner_id;

    RETURN jsonb_build_object(
      'success', true,
      'reason', 'partner_updated',
      'message', 'Parceiro atualizado com sucesso.',
      'athlete_id', v_partner_id,
      'partner_id', v_partner_id,
      'agreement_id', NULL,
      'payment_id', NULL,
      'barter_total_cost', 0,
      'total_new_products_cost', 0,
      'remaining_balance', 0,
      'new_items', '[]'::jsonb,
      'new_items_count', 0,
      'stock_updated', false
    );

  END IF;


  -- =========================================================
  -- 10. PROCURA ACORDO ATIVO
  --
  -- Sem acordo ativo, usa o do ciclo atual já quitado (vencimento
  -- de hoje em diante): editar não abre um ciclo novo por engano.
  -- A virada do ciclo é feita por contacts.renew_partner_agreements.
  -- =========================================================

  SELECT
    COUNT(*)
  INTO
    v_active_agreements_count
  FROM contacts.partner_agreements pa
  WHERE pa.partner_id = v_partner_id
    AND pa.status = 'active';


  IF v_active_agreements_count = 0 THEN

    SELECT pa.id
    INTO v_agreement_id
    FROM contacts.partner_agreements pa
    WHERE pa.partner_id = v_partner_id
      AND pa.status = 'completed'
      AND pa.ends_at >= (now() AT TIME ZONE 'America/Sao_Paulo')::date
    ORDER BY pa.ends_at DESC, pa.id DESC
    LIMIT 1;

    IF v_agreement_id IS NOT NULL THEN
      v_active_agreements_count := 1;
    END IF;

  END IF;


  -- Segurança: não escolhe um acordo arbitrariamente.
  IF v_active_agreements_count > 1 THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'multiple_active_agreements',
      'message', 'O parceiro possui mais de um acordo ativo. A operação foi cancelada para evitar alteração no acordo incorreto.'
    );

  END IF;


  -- =========================================================
  -- 11. SE EXISTE ACORDO ATIVO
  -- =========================================================

  IF v_active_agreements_count = 1 THEN

    SELECT
      pa.id
    INTO
      v_agreement_id
    FROM contacts.partner_agreements pa
    WHERE pa.partner_id = v_partner_id
      AND (pa.status = 'active' OR pa.id = v_agreement_id)
    ORDER BY (pa.status = 'active') DESC, pa.created_at DESC
    LIMIT 1
    FOR UPDATE;


    v_agreement_exists := true;


    -- Total já pago
    SELECT
      ROUND(
        COALESCE(
          SUM(pp.amount),
          0
        ),
        2
      )
    INTO
      v_paid_before
    FROM contacts.partner_payments pp
    WHERE pp.agreement_id = v_agreement_id
      AND pp.status = 'completed';


    -- =======================================================
    -- Não permite reduzir o acordo abaixo do que já foi pago
    -- =======================================================

    IF ROUND(
         p_barter_total_cost,
         2
       ) < v_paid_before
    THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'barter_total_below_paid',
        'message', 'O valor da permuta não pode ser menor que o valor já pago neste acordo.',
        'already_paid', v_paid_before,
        'requested_total', ROUND(p_barter_total_cost, 2)
      );

    END IF;


    v_remaining_before :=
      ROUND(
        p_barter_total_cost - v_paid_before,
        2
      );


    -- =======================================================
    -- Se não há saldo e vier produto novo, bloqueia
    -- =======================================================

    IF v_has_new_items
       AND v_remaining_before <= 0
    THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'items_total_exceeds_agreement',
        'message', 'Não existe saldo disponível no acordo para adicionar novos produtos.',
        'remaining_balance', v_remaining_before
      );

    END IF;


  ELSE

    -- =======================================================
    -- Não existe acordo ativo.
    --
    -- A regra já existente determina que um novo acordo
    -- deve ser criado.
    -- =======================================================

    v_paid_before := 0;

    v_remaining_before :=
      ROUND(
        p_barter_total_cost,
        2
      );

  END IF;


  -- =========================================================
  -- 12. ATUALIZA PARCEIRO
  -- =========================================================

  UPDATE contacts.athletes
  SET
    name =
      v_name,

    product_brands =
      v_product_brands,

    barter_total_cost =
      ROUND(
        p_barter_total_cost,
        2
      ),

    sponsorship_expiration_date =
      p_sponsorship_expiration_date,

    updated_at =
      now()

  WHERE id = v_partner_id;


  -- =========================================================
  -- 13. ATUALIZA ACORDO EXISTENTE
  --
  -- NOVO:
  --
  -- starts_at = data em que recebeu os produtos
  -- ends_at   = vencimento
  -- =========================================================

  IF v_agreement_exists THEN

    UPDATE contacts.partner_agreements

    SET
      total_amount =
        ROUND(
          p_barter_total_cost,
          2
        ),

      starts_at =
        p_product_received_date,

      ends_at =
        p_sponsorship_expiration_date,

      status =
        CASE

          WHEN NOT v_has_new_items
               AND ROUND(
                 p_barter_total_cost,
                 2
               ) = v_paid_before

            THEN 'completed'

          ELSE 'active'

        END,

      updated_at =
        now()

    WHERE id = v_agreement_id;


  ELSE

    -- =======================================================
    -- 14. CRIA NOVO ACORDO
    --
    -- NÃO usa mais CURRENT_DATE.
    -- =======================================================

    INSERT INTO contacts.partner_agreements (
      partner_id,
      total_amount,
      starts_at,
      ends_at,
      status,
      notes
    )
    VALUES (
      v_partner_id,

      ROUND(
        p_barter_total_cost,
        2
      ),

      p_product_received_date,

      p_sponsorship_expiration_date,

      'active',

      'Acordo criado automaticamente durante edição do parceiro'
    )

    RETURNING id
    INTO v_agreement_id;

  END IF;


  -- =========================================================
  -- 15. SE NÃO EXISTEM PRODUTOS NOVOS
  -- =========================================================

  IF NOT v_has_new_items THEN

    v_remaining_balance :=
      ROUND(
        p_barter_total_cost - v_paid_before,
        2
      );


    v_agreement_status :=
      CASE

        WHEN v_remaining_balance = 0
          THEN 'completed'

        ELSE 'active'

      END;


    RETURN jsonb_build_object(

      'success',
        true,

      'reason',
        'partner_updated',

      'message',
        'Parceiro atualizado com sucesso.',


      'athlete_id',
        v_partner_id,

      'partner_id',
        v_partner_id,


      'agreement_id',
        v_agreement_id,

      'payment_id',
        NULL,


      'product_received_date',
        p_product_received_date,

      'sponsorship_expiration_date',
        p_sponsorship_expiration_date,


      'barter_total_cost',
        ROUND(
          p_barter_total_cost,
          2
        ),

      'total_new_products_cost',
        0,

      'remaining_balance',
        v_remaining_balance,

      'agreement_status',
        v_agreement_status,

      'new_items',
        '[]'::jsonb,

      'new_items_count',
        0,

      'stock_updated',
        false

    );

  END IF;


  -- =========================================================
  -- 16. ADICIONA SOMENTE OS NOVOS PRODUTOS
  --
  -- NÃO reenviamos produtos antigos.
  --
  -- create_partner_product_payment cuida de:
  --
  -- - agrupamento de IDs repetidos
  -- - validação produto
  -- - cost_price
  -- - estoque
  -- - locks
  -- - saldo do acordo
  -- - partner_payments
  -- - partner_payment_items
  -- - stock_movements
  -- - reference_type partner_product_payment
  -- - baixa stock_balances
  -- =========================================================

  v_payment_result :=
    contacts.create_partner_product_payment(

      v_agreement_id::text,

      v_partner_id::text,

      v_new_items::text,

      'Produtos adicionados durante edição do parceiro',

      NULLIF(
        BTRIM(
          COALESCE(
            p_user_id,
            ''
          )
        ),
        ''
      )

    );


  -- =========================================================
  -- 17. SE PAGAMENTO FALHAR
  --
  -- Força rollback de:
  --
  -- update parceiro
  -- update/insert acordo
  -- pagamento
  -- itens
  -- stock_movements
  -- stock_balances
  -- =========================================================

  IF COALESCE(
       (
         v_payment_result
           ->> 'success'
       )::boolean,
       false
     ) <> true
  THEN


    v_child_reason :=
      COALESCE(
        NULLIF(
          v_payment_result
            ->> 'reason',
          ''
        ),
        'unexpected_error'
      );


    -- =======================================================
    -- Converte reasons internos para contrato desta RPC
    -- =======================================================

    v_failure_reason :=
      CASE v_child_reason

        WHEN 'invalid_items_json'
          THEN 'invalid_items_json'

        WHEN 'items_must_be_array'
          THEN 'invalid_items_json'

        WHEN 'items_required'
          THEN 'invalid_items_json'

        WHEN 'invalid_item_format'
          THEN 'invalid_items_json'

        WHEN 'invalid_item_values'
          THEN 'invalid_items_json'

        WHEN 'product_id_required'
          THEN 'invalid_items_json'

        WHEN 'invalid_product_quantity'
          THEN 'invalid_items_json'

        WHEN 'product_not_found'
          THEN 'product_not_found'

        WHEN 'product_not_available'
          THEN 'product_not_available'

        WHEN 'product_without_cost_price'
          THEN 'product_not_available'

        WHEN 'stock_balance_not_found'
          THEN 'product_not_available'

        WHEN 'insufficient_stock'
          THEN 'insufficient_stock'

        WHEN 'payment_exceeds_agreement_balance'
          THEN 'items_total_exceeds_agreement'

        WHEN 'agreement_without_balance'
          THEN 'items_total_exceeds_agreement'

        WHEN 'partner_not_found_or_inactive'
          THEN 'partner_not_found'

        ELSE
          'unexpected_error'

      END;


    -- =======================================================
    -- Mensagem amigável
    -- =======================================================

    v_failure_message :=
      CASE v_failure_reason

        WHEN 'invalid_items_json'
          THEN 'A lista de novos produtos é inválida.'

        WHEN 'product_not_found'
          THEN 'Um dos produtos selecionados não foi encontrado.'

        WHEN 'product_not_available'
          THEN 'Um dos produtos selecionados não está disponível para pagamento.'

        WHEN 'insufficient_stock'
          THEN 'Estoque insuficiente para o produto selecionado.'

        WHEN 'items_total_exceeds_agreement'
          THEN 'O custo dos novos produtos ultrapassa o saldo disponível do acordo.'

        WHEN 'partner_not_found'
          THEN 'Parceiro não encontrado ou inativo.'

        ELSE
          'Não foi possível concluir a edição do parceiro.'

      END;


    -- =======================================================
    -- Preserva também detalhes do erro interno.
    --
    -- Exemplo:
    --
    -- product_id
    -- product_name
    -- requested_quantity
    -- available_quantity
    -- =======================================================

    v_failure_payload :=
      v_payment_result
      ||
      jsonb_build_object(
        'success', false,
        'reason', v_failure_reason,
        'message', v_failure_message
      );


    RAISE EXCEPTION
      USING
        ERRCODE = 'P0001',
        MESSAGE = 'atomic_partner_update_failed';

  END IF;


  -- =========================================================
  -- 18. PAYMENT ID
  -- =========================================================

  v_payment_id :=
    (
      v_payment_result
        ->> 'payment_id'
    )::bigint;


  -- =========================================================
  -- 19. CUSTO DOS NOVOS PRODUTOS
  -- =========================================================

  v_total_new_products_cost :=
    ROUND(
      COALESCE(
        (
          v_payment_result
            -> 'agreement'
            ->> 'payment_amount'
        )::numeric,
        0
      ),
      2
    );


  -- =========================================================
  -- 20. SALDO RESTANTE
  -- =========================================================

  v_remaining_balance :=
    ROUND(
      COALESCE(
        (
          v_payment_result
            -> 'agreement'
            ->> 'balance_after'
        )::numeric,
        0
      ),
      2
    );


  -- =========================================================
  -- 21. STATUS
  -- =========================================================

  v_agreement_status :=
    COALESCE(

      v_payment_result
        -> 'agreement'
        ->> 'status',

      CASE

        WHEN v_remaining_balance = 0
          THEN 'completed'

        ELSE 'active'

      END

    );


  -- =========================================================
  -- 22. RETORNO DE SUCESSO
  -- =========================================================

  RETURN jsonb_build_object(

    'success',
      true,

    'reason',
      'partner_updated_with_products',

    'message',
      'Parceiro atualizado e novos produtos registrados com sucesso.',


    'athlete_id',
      v_partner_id,

    'partner_id',
      v_partner_id,


    'agreement_id',
      v_agreement_id,

    'payment_id',
      v_payment_id,


    -- Datas
    'product_received_date',
      p_product_received_date,

    'sponsorship_expiration_date',
      p_sponsorship_expiration_date,


    -- Valores
    'barter_total_cost',
      ROUND(
        p_barter_total_cost,
        2
      ),

    'total_new_products_cost',
      v_total_new_products_cost,

    'remaining_balance',
      v_remaining_balance,

    'agreement_status',
      v_agreement_status,


    -- Novos produtos
    'new_items',
      COALESCE(
        v_payment_result
          -> 'items',
        '[]'::jsonb
      ),

    'new_items_count',
      COALESCE(
        (
          v_payment_result
            ->> 'items_count'
        )::integer,
        0
      ),


    -- Estoque
    'stock_updated',
      COALESCE(
        (
          v_payment_result
            ->> 'stock_updated'
        )::boolean,
        false
      ),

    'stock_movement_type',
      v_payment_result
        ->> 'stock_movement_type',

    'stock_reference_type',
      v_payment_result
        ->> 'stock_reference_type'

  );


EXCEPTION


  -- =========================================================
  -- ERRO CONTROLADO
  -- =========================================================

  WHEN SQLSTATE 'P0001' THEN

    RETURN COALESCE(

      v_failure_payload,

      jsonb_build_object(
        'success', false,
        'reason',
          COALESCE(
            v_failure_reason,
            'unexpected_error'
          ),
        'message',
          COALESCE(
            v_failure_message,
            'Não foi possível concluir a operação.'
          )
      )

    );


  -- =========================================================
  -- ERRO NÃO PREVISTO
  -- =========================================================

  WHEN OTHERS THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'unexpected_error',
      'message', 'Não foi possível concluir a edição do parceiro.'
    );


END;
$function$;

-- =========================================================
-- Ciclo mensal da permuta
--
-- Quando o vencimento passa, o parceiro (atleta ou influenciador, ativo e com
-- valor combinado) entra no ciclo seguinte: mesmo valor, vencimento um mês
-- depois e nada pago ainda. O ciclo anterior fica encerrado no histórico.
-- Se ficou mais de um mês sem virar, pula direto para o ciclo que contém hoje.
-- =========================================================

create or replace function contacts.renew_partner_agreements(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_months int;
  v_starts date;
  v_ends date;
  v_renewed int := 0;
begin
  for r in
    select a.id as partner_id,
           coalesce(nullif(a.barter_total_cost, 0), last.total_amount) as total,
           last.ends_at
      from contacts.athletes a
      join lateral (
        select pa.total_amount, pa.ends_at
          from contacts.partner_agreements pa
         where pa.partner_id = a.id
           and pa.status <> 'cancelled'
           and pa.ends_at is not null
         order by pa.ends_at desc, pa.id desc
         limit 1
      ) last on true
     where a.is_active
       and a.profile_type::text in ('athlete', 'influencer')
       and last.ends_at < p_today
       and coalesce(nullif(a.barter_total_cost, 0), last.total_amount) > 0
     for update of a
  loop
    v_months := 1;
    while (r.ends_at + make_interval(months => v_months))::date < p_today loop
      v_months := v_months + 1;
    end loop;
    v_starts := (r.ends_at + make_interval(months => v_months - 1))::date + 1;
    v_ends := (r.ends_at + make_interval(months => v_months))::date;

    update contacts.partner_agreements
       set status = 'completed',
           notes = concat_ws(' · ', nullif(notes, ''), 'Ciclo encerrado na virada do mês'),
           updated_at = now()
     where partner_id = r.partner_id
       and status = 'active';

    insert into contacts.partner_agreements (partner_id, total_amount, starts_at, ends_at, status, notes)
    values (r.partner_id, round(r.total, 2), v_starts, v_ends, 'active', 'Ciclo mensal aberto automaticamente');

    update contacts.athletes
       set sponsorship_expiration_date = v_ends,
           updated_at = now()
     where id = r.partner_id;

    v_renewed := v_renewed + 1;
  end loop;

  return jsonb_build_object('success', true, 'renewed', v_renewed, 'today', p_today);
end;
$$;

-- Ciclo atual de cada parceiro ativo (para a lista): valor combinado, pago em
-- produtos e em dinheiro, e as vendas que ele trouxe.
create or replace function contacts.get_partner_cycles()
returns table (
  partner_id bigint,
  agreement_id bigint,
  starts_at date,
  ends_at date,
  total_amount numeric,
  paid_products numeric,
  paid_cash numeric,
  sales_amount numeric,
  sales_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id,
         cur.id,
         cur.starts_at,
         cur.ends_at,
         coalesce(cur.total_amount, 0),
         coalesce(paid.products, 0),
         coalesce(paid.cash, 0),
         coalesce(sales.amount, 0),
         coalesce(sales.cnt, 0)
    from contacts.athletes a
    left join lateral (
      select pa.id, pa.starts_at, pa.ends_at, pa.total_amount
        from contacts.partner_agreements pa
       where pa.partner_id = a.id
         and pa.status <> 'cancelled'
       order by (pa.status = 'active') desc, pa.ends_at desc nulls last, pa.id desc
       limit 1
    ) cur on true
    left join lateral (
      select sum(pp.amount) filter (where pp.payment_type = 'product') as products,
             sum(pp.amount) filter (where pp.payment_type = 'cash') as cash
        from contacts.partner_payments pp
       where pp.agreement_id = cur.id
         and pp.status = 'completed'
    ) paid on true
    left join lateral (
      select sum(asa.sale_amount) as amount, count(*) as cnt
        from contacts.athlete_sale_attributions asa
       where asa.athlete_id = a.id
    ) sales on true
   where a.is_active;
$$;

-- Vira já quem está vencido.
select contacts.renew_partner_agreements();
