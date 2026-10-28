-- Estrutura de produção (sem dados) para os testes em Docker. Gerado por scripts/prepare-test-schema.py.
--
-- PostgreSQL database dump
--

\restrict 7gf99Slz3h3FUpOBDu46eWHIPTZ81mQJvwRhxvB8Q2ZfWXCkD11myxBT09FoJ7A

-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.7 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: catalog; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA catalog;


--
-- Name: contacts; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA contacts;


--
-- Name: finance; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA finance;


--
-- Name: inventory; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA inventory;


--
-- Name: orders; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA orders;


--
-- Name: reports; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA reports;


--
-- Name: sessions_hub; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA sessions_hub;


--
-- Name: pg_stat_statements; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION pg_stat_statements; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: pg_trgm; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION pg_trgm; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: supabase_vault; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION supabase_vault; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: unaccent; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION unaccent; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: uuid-ossp; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION "uuid-ossp"; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: vector; Type: EXTENSION; Schema: -; Owner: -
--



--
-- Name: EXTENSION vector; Type: COMMENT; Schema: -; Owner: -
--



--
-- Name: athlete_profile_type; Type: TYPE; Schema: contacts; Owner: -
--

CREATE TYPE contacts.athlete_profile_type AS ENUM (
    'athlete',
    'influencer'
);


--
-- Name: build_meta_catalog_order(jsonb); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.build_meta_catalog_order(p_input jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_catalog_id text;
  v_include_insurance boolean;
  v_include_discount boolean;
  v_items jsonb;
  v_subtotal numeric := 0;
  v_insurance numeric := 0;
  v_discount numeric := 0;
  v_total numeric := 0;
begin
  v_catalog_id := p_input->>'catalog_id';
  v_include_insurance := coalesce((p_input->>'include_insurance')::boolean, false);
  v_include_discount := coalesce((p_input->>'include_discount')::boolean, false);

  with input_products as (
    select
      (item->>'id')::bigint as product_id,
      coalesce((item->>'quantity')::int, 1) as quantity
    from jsonb_array_elements(coalesce(p_input->'products', '[]'::jsonb)) item
  ),
  products_found as (
    select
      mp.product_id,
      coalesce(p.public_name, p.name) as name,
      mp.title,
      mp.price,
      ip.quantity,
      regexp_replace(mp.price, '[^0-9.]', '', 'g')::numeric as unit_price
    from input_products ip
    join catalog.meta_catalog_products mp
      on mp.product_id = ip.product_id
    join catalog.products p
      on p.id = mp.product_id
    where p.is_active = true
      and p.is_deleted = false
  )
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'productRetailerId', product_id::text,
          'name', name,
          'title', title,
          'currency', 'BRL',
          'itemPrice', unit_price,
          'quantity', quantity,
          'totalPrice', unit_price * quantity
        )
        order by product_id
      ),
      '[]'::jsonb
    ),
    coalesce(sum(unit_price * quantity), 0)
  into v_items, v_subtotal
  from products_found;

  if v_include_insurance then
    v_insurance := round(v_subtotal * 0.15, 2);
  end if;

  if v_include_discount then
    v_discount := 0;
  end if;

  v_total := v_subtotal + v_insurance - v_discount;

  return jsonb_build_object(
    'order',
    jsonb_build_object(
      'items', v_items,
      'catalogId', v_catalog_id,
      'subtotal', jsonb_build_object('BRL', v_subtotal),
      'insurance', jsonb_build_object('BRL', v_insurance),
      'discount', jsonb_build_object('BRL', v_discount),
      'total', jsonb_build_object('BRL', v_total)
    )
  );
end;
$$;


--
-- Name: clean_stale_product_embeddings(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.clean_stale_product_embeddings() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public'
    AS $$
declare
  v_deleted_count integer := 0;
begin
  with product_stock as (
    select
      sb.product_id,
      coalesce(sum(sb.quantity), 0) as total_quantity
    from inventory.stock_balances sb
    group by sb.product_id
  ),
  stale_embeddings as (
    select pe.product_id
    from catalog.product_embedding pe
    left join catalog.products p
      on p.id = pe.product_id
    left join catalog.brands b
      on b.id = p.brand_id
    left join product_stock ps
      on ps.product_id = p.id
    where
      p.id is null
      or coalesce(p.is_active, false) = false
      or coalesce(p.is_deleted, false) = true
      or coalesce(ps.total_quantity, 0) <= 0
      or coalesce(p.sale_price, 0) <= 0
      or (
        b.id is not null
        and (
          coalesce(b.is_active, false) = false
          or coalesce(b.is_deleted, false) = true
        )
      )
      or pe.price is distinct from p.sale_price
      or pe.brand_name is distinct from b.name
  )
  delete from catalog.product_embedding pe
  using stale_embeddings se
  where pe.product_id = se.product_id;

  get diagnostics v_deleted_count = row_count;

  return jsonb_build_object(
    'success', true,
    'deleted_count', v_deleted_count
  );
end;
$$;


--
-- Name: clear_product_embeddings(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.clear_product_embeddings() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public', 'extensions'
    AS $$
declare
  v_deleted_count integer;
begin
  delete from catalog.product_embedding;

  get diagnostics v_deleted_count = row_count;

  return jsonb_build_object(
    'success', true,
    'deleted_count', v_deleted_count
  );
end;
$$;


--
-- Name: create_brand(text, text, text, boolean); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.create_brand(p_name text, p_description text DEFAULT NULL::text, p_logo_url text DEFAULT NULL::text, p_is_active boolean DEFAULT true) RETURNS TABLE(id bigint, name text, description text, logo_url text, is_active boolean, is_deleted boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_brand_id bigint;
begin
  if exists (
    select 1
    from catalog.brands br
    where lower(br.name) = lower(trim(p_name))
      and br.is_deleted = false
  ) then
    raise exception 'Já existe uma marca com esse nome';
  end if;

  insert into catalog.brands (
    name,
    description,
    logo_url,
    is_active,
    is_deleted
  )
  values (
    trim(p_name),
    p_description,
    p_logo_url,
    coalesce(p_is_active, true),
    false
  )
  returning catalog.brands.id into v_brand_id;

  return query
  select
    br.id,
    br.name,
    br.description,
    br.logo_url,
    br.is_active,
    br.is_deleted,
    br.created_at,
    br.updated_at
  from catalog.brands br
  where br.id = v_brand_id;
end;
$$;


--
-- Name: create_product(text, text, bigint, bigint, numeric, numeric); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.create_product(p_name text, p_code text, p_supplier_id bigint, p_group_id bigint, p_cost_price numeric, p_margin_percent numeric) RETURNS TABLE(id bigint, code text, name text, supplier_id bigint, group_id bigint, cost_price numeric, margin_percent numeric, sale_price numeric, is_active boolean, is_deleted boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_product_id bigint;
  v_sale_price numeric;
begin
  v_sale_price := coalesce(p_cost_price, 0) * (1 + coalesce(p_margin_percent, 0) / 100.0);

  insert into catalog.products (
    name,
    code,
    supplier_id,
    group_id,
    cost_price,
    margin_percent,
    sale_price,
    is_active,
    is_deleted
  )
  values (
    p_name,
    p_code,
    p_supplier_id,
    p_group_id,
    coalesce(p_cost_price, 0),
    coalesce(p_margin_percent, 0),
    v_sale_price,
    true,
    false
  )
  returning products.id into v_product_id;

  return query
  select
    p.id,
    p.code,
    p.name,
    p.supplier_id,
    p.group_id,
    p.cost_price,
    p.margin_percent,
    p.sale_price,
    p.is_active,
    p.is_deleted,
    p.created_at,
    p.updated_at
  from catalog.products p
  where p.id = v_product_id;
end;
$$;


--
-- Name: create_product_group(text, text, boolean); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.create_product_group(p_name text, p_description text DEFAULT NULL::text, p_is_active boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_group catalog.product_groups;
begin
  if p_name is null or btrim(p_name) = '' then
    return jsonb_build_object(
      'success', false,
      'message', 'Nome do grupo é obrigatório'
    );
  end if;

  insert into catalog.product_groups (
    name,
    description,
    is_active,
    is_deleted,
    created_at,
    updated_at
  )
  values (
    btrim(p_name),
    nullif(btrim(p_description), ''),
    coalesce(p_is_active, true),
    false,
    now(),
    now()
  )
  returning *
  into v_group;

  return jsonb_build_object(
    'success', true,
    'message', 'Grupo de produto criado com sucesso',
    'product_group', to_jsonb(v_group)
  );

exception
  when unique_violation then
    return jsonb_build_object(
      'success', false,
      'message', 'Já existe um grupo de produto com esse nome',
      'name', p_name
    );

  when others then
    return jsonb_build_object(
      'success', false,
      'message', sqlerrm
    );
end;
$$;


--
-- Name: deactivate_brand_service_role(jsonb); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.deactivate_brand_service_role(jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $_$
declare
  v_brand catalog.brands;
  v_brand_id bigint;
begin
  v_brand_id := nullif($1->>'id', '')::bigint;

  update catalog.brands
  set
    is_active = false,
    updated_at = now()
  where id = v_brand_id
    and is_deleted = false
  returning * into v_brand;

  if not found then
    raise exception 'Marca não encontrada';
  end if;

  return to_jsonb(v_brand);
end;
$_$;


--
-- Name: get_all_meta_catalog_products(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.get_all_meta_catalog_products() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_result jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_id', mcp.product_id,
        'title', mcp.title,
        'description', mcp.description,
        'availability', mcp.availability,
        'condition', mcp.condition,
        'price', mcp.price,
        'link', mcp.link,
        'image_link', mcp.image_link,
        'brand', mcp.brand,
        'updated_at', mcp.updated_at
      )
      order by mcp.updated_at desc, mcp.product_id desc
    ),
    '[]'::jsonb
  )
  into v_result
  from catalog.meta_catalog_products mcp;

  return jsonb_build_object(
    'success', true,
    'count', jsonb_array_length(v_result),
    'data', v_result
  );
end;
$$;


--
-- Name: get_available_meta_catalog_products(text); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.get_available_meta_catalog_products(p_search text DEFAULT NULL::text) RETURNS TABLE(product_id bigint, title text, description text, price text, image_link text, brand text, stock numeric)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
begin
  return query
  select
    m.product_id,
    m.title,
    m.description,
    m.price,
    m.image_link,
    m.brand,
    coalesce(sb.quantity, 0) as stock
  from catalog.meta_catalog_products m
  join catalog.products p
    on p.id = m.product_id
  left join inventory.stock_balances sb
    on sb.product_id = p.id
  where
    p.is_active = true
    and p.is_deleted = false
    and m.availability = 'in stock'
    and coalesce(sb.quantity, 0) > 0
    and (
      p_search is null
      or m.product_id::text = trim(p_search)
      or p.id::text = trim(p_search)
      or m.title ilike '%' || p_search || '%'
      or m.description ilike '%' || p_search || '%'
      or m.brand ilike '%' || p_search || '%'
    )
  order by
    p.display_order asc,
    m.title asc;
end;
$$;


--
-- Name: get_product_groups(integer, integer); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.get_product_groups(p_limit integer DEFAULT 50, p_page integer DEFAULT 1) RETURNS TABLE(id bigint, name text, description text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone, is_deleted boolean, total_count bigint)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
  select
    pg.id,
    pg.name,
    pg.description,
    pg.is_active,
    pg.created_at,
    pg.updated_at,
    pg.is_deleted,
    count(*) over() as total_count
  from catalog.product_groups pg
  where pg.is_deleted = false
  order by pg.name
  limit coalesce(p_limit, 50)
  offset greatest(coalesce(p_page, 1) - 1, 0) * coalesce(p_limit, 50);
$$;


--
-- Name: get_product_groups(bigint, integer, integer); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.get_product_groups(p_client_id bigint, p_limit integer DEFAULT 50, p_page integer DEFAULT 1) RETURNS TABLE(id bigint, name text, description text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone, is_deleted boolean, total_count bigint)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
  select
    pg.id,
    pg.name,
    pg.description,
    pg.is_active,
    pg.created_at,
    pg.updated_at,
    pg.is_deleted,
    count(*) over() as total_count
  from catalog.product_groups pg
  where pg.is_deleted = false
  order by pg.name
  limit coalesce(p_limit, 50)
  offset greatest(coalesce(p_page, 1) - 1, 0) * coalesce(p_limit, 50);
$$;


--
-- Name: get_products_without_embedding(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.get_products_without_embedding() RETURNS TABLE(product_id bigint, product_name text, description text, price numeric, brand_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public', 'extensions'
    AS $$
  select
    p.id as product_id,

    coalesce(
      nullif(p.public_name, ''),
      nullif(p.short_name, ''),
      nullif(p.name, '')
    ) as product_name,

    p.description,
    p.sale_price as price,
    b.name as brand_name

  from catalog.products p

  join inventory.stock_balances sb
    on sb.product_id = p.id

  left join catalog.brands b
    on b.id = p.brand_id

  left join catalog.product_embedding pe
    on pe.product_id = p.id

  where p.is_active = true
    and p.is_deleted = false
    and sb.quantity > 0
    and p.sale_price > 0
    and pe.product_id is null
    and (
      b.id is null
      or (
        b.is_active = true
        and b.is_deleted = false
      )
    )

  order by
    coalesce(
      nullif(p.public_name, ''),
      nullif(p.short_name, ''),
      nullif(p.name, '')
    ) asc;
$$;


--
-- Name: get_public_products(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.get_public_products() RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public'
    AS $$
  select jsonb_build_object(
    'products', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id',                p.id,
            'code',              p.code,
            'name',              p.name,
            'short_name',        p.short_name,
            'public_name',       p.public_name,
            'description',       p.description,
            'brand_id',          b.id,
            'brand_name',        b.name,
            'group_id',          g.id,
            'group_name',        g.name,
            'active_ingredient', p.active_ingredient,
            'dosage',            p.dosage,
            'volume',            p.volume,
            'route',             p.route,
            'presentation',      p.presentation,
            'price',             p.sale_price,
            'stock_quantity',    sb.quantity,
            'image_url',         p.image_url,
            'is_active',         p.is_active,
            'display_order',     p.display_order
          )
          order by
            p.display_order asc nulls last,
            coalesce(p.public_name, p.short_name, p.name) asc
        ),
        '[]'::jsonb
      )
      from catalog.products p
      join inventory.stock_balances sb
        on sb.product_id = p.id
      left join catalog.brands b
        on b.id = p.brand_id
      left join catalog.product_groups g
        on g.id = p.group_id
      where p.is_active = true
        and p.is_deleted = false
        and sb.quantity > 0
        and (
          b.id is null
          or (
            b.is_active = true
            and b.is_deleted = false
          )
        )
        and (
          g.id is null
          or (
            g.is_active = true
            and g.is_deleted = false
          )
        )
    ),
    'brands', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id',          b.id,
            'name',        b.name,
            'description', b.description,
            'logo_url',    b.logo_url
          )
          order by b.name asc
        ),
        '[]'::jsonb
      )
      from catalog.brands b
      where b.is_active = true
        and b.is_deleted = false
        and exists (
          select 1
          from catalog.products p
          join inventory.stock_balances sb
            on sb.product_id = p.id
          where p.brand_id = b.id
            and p.is_active = true
            and p.is_deleted = false
            and sb.quantity > 0
        )
    )
  );
$$;


--
-- Name: insert_product_embedding(bigint, text, extensions.vector, numeric, text); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.insert_product_embedding(p_product_id bigint, p_description text, p_embedding extensions.vector, p_price numeric, p_brand_name text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public', 'extensions'
    AS $$
begin
  insert into catalog.product_embedding (
    product_id,
    description,
    embedding,
    price,
    brand_name
  )
  values (
    p_product_id,
    p_description,
    p_embedding,
    p_price,
    p_brand_name
  )
  on conflict (product_id)
  do update set
    description = excluded.description,
    embedding = excluded.embedding,
    price = excluded.price,
    brand_name = excluded.brand_name;

  return jsonb_build_object(
    'success', true,
    'product_id', p_product_id,
    'message', 'Product embedding inserted/updated successfully'
  );
end;
$$;


--
-- Name: list_abacatepay_products_to_create(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.list_abacatepay_products_to_create() RETURNS TABLE(product_id bigint, external_id text, name text, description text, image_url text, price_cents integer, currency text)
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select
    p.id as product_id,
    'catalog-product-' || p.id::text || '-' || ceil((p.sale_price * 100) * 1.08)::integer::text as external_id,
    coalesce(p.public_name, p.short_name, p.name) as name,
    coalesce(p.description, p.notes, p.name) as description,
    p.image_url,
    ceil((p.sale_price * 100) * 1.08)::integer as price_cents,
    'BRL' as currency
  from catalog.products p
  left join catalog.abacatepay_products ap
    on ap.product_id = p.id
   and ap.is_current = true
   and ap.price_cents = ceil((p.sale_price * 100) * 1.08)::integer
  where p.is_active = true
    and p.is_deleted = false
    and p.sale_price > 0
    and ap.id is null
  order by p.id;
$$;


--
-- Name: list_active_brands(integer, integer); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.list_active_brands(p_limit integer DEFAULT 50, p_page integer DEFAULT 1) RETURNS TABLE(id bigint, name text, description text, logo_url text, is_active boolean, is_deleted boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
  select
    b.id,
    b.name,
    b.description,
    b.logo_url,
    b.is_active,
    b.is_deleted,
    b.created_at,
    b.updated_at
  from catalog.brands b
  where b.is_deleted = false
    and b.is_active = true
  order by b.name asc
  limit greatest(coalesce(p_limit, 50), 1)
  offset (greatest(coalesce(p_page, 1), 1) - 1) * greatest(coalesce(p_limit, 50), 1);
$$;


--
-- Name: list_products(text, bigint, bigint, boolean); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.list_products(p_search text DEFAULT NULL::text, p_group_id bigint DEFAULT NULL::bigint, p_supplier_id bigint DEFAULT NULL::bigint, p_is_active boolean DEFAULT NULL::boolean) RETURNS TABLE(id bigint, code text, barcode text, name text, short_name text, public_name text, description text, notes text, product_type text, unit_type text, is_service boolean, cost_price numeric, margin_percent numeric, sale_price numeric, minimum_stock numeric, stock_quantity numeric, is_below_minimum boolean, supplier_id bigint, group_id bigint, brand_id bigint, brand_name text, image_url text, active_ingredient text, dosage text, volume text, route text, presentation text, display_order integer, is_active boolean, is_deleted boolean, created_at timestamp with time zone, updated_at timestamp with time zone, replenishment_interval_days integer, replenishment_cadence_label text, replenishment_reminder_lead_days integer, replenishment_is_recurring boolean, replenishment_notes text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public'
    AS $$
  select
    p.id,
    p.code,
    p.barcode,
    p.name,
    p.short_name,
    p.public_name,
    p.description,
    p.notes,
    p.product_type,
    p.unit_type,
    p.is_service,
    p.cost_price,
    p.margin_percent,
    p.sale_price,
    p.minimum_stock,

    coalesce(sb.quantity, 0) as stock_quantity,

    case
      when coalesce(sb.quantity, 0) <= coalesce(p.minimum_stock, 0)
      then true
      else false
    end as is_below_minimum,

    p.supplier_id,
    p.group_id,
    p.brand_id,
    b.name as brand_name,
    p.image_url,
    p.active_ingredient,
    p.dosage,
    p.volume,
    p.route,
    p.presentation,
    p.display_order,
    p.is_active,
    p.is_deleted,
    p.created_at,
    p.updated_at,

    r.interval_days as replenishment_interval_days,
    r.cadence_label as replenishment_cadence_label,
    r.reminder_lead_days as replenishment_reminder_lead_days,
    r.is_recurring as replenishment_is_recurring,
    r.notes as replenishment_notes

  from catalog.products p

  left join inventory.stock_balances sb
    on sb.product_id = p.id

  left join catalog.brands b
    on b.id = p.brand_id
   and coalesce(b.is_deleted, false) = false
   and coalesce(b.is_active, true) = true

  left join catalog.product_replenishment r
    on r.product_id = p.id

  where coalesce(p.is_deleted, false) = false
    and (
      p_search is null
      or trim(p_search) = ''
      or p.name ilike '%' || trim(p_search) || '%'
      or coalesce(p.short_name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.public_name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.description, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.notes, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.code, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.barcode, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.active_ingredient, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.dosage, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.volume, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.route, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.presentation, '') ilike '%' || trim(p_search) || '%'
      or coalesce(b.name, '') ilike '%' || trim(p_search) || '%'
    )
    and (p_group_id is null or p.group_id = p_group_id)
    and (p_supplier_id is null or p.supplier_id = p_supplier_id)
    and (p_is_active is null or p.is_active = p_is_active)

  order by
    p.display_order asc nulls last,
    p.name asc;
$$;


--
-- Name: mark_stale_abacatepay_card_products(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.mark_stale_abacatepay_card_products() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_updated_count integer := 0;
begin
  update catalog.abacatepay_products ap
  set
    is_current = false,
    status = 'inactive',
    updated_at = now()
  from catalog.products p
  where ap.product_id = p.id
    and ap.is_current = true
    and p.is_active = true
    and p.is_deleted = false
    and p.sale_price > 0
    and ap.price_cents <> ceil((p.sale_price * 100) * 1.08)::integer;

  get diagnostics v_updated_count = row_count;

  return jsonb_build_object(
    'success', true,
    'updated_count', v_updated_count,
    'rule', 'card_price = sale_price + 8%'
  );
end;
$$;


--
-- Name: refresh_all_meta_catalog_products(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.refresh_all_meta_catalog_products() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public'
    AS $$
declare
  v_product_id bigint;
  v_processed_count integer := 0;
  v_meta_count integer := 0;
begin
  for v_product_id in
    select id
    from catalog.products
  loop
    perform catalog.refresh_meta_catalog_product(v_product_id);

    v_processed_count := v_processed_count + 1;
  end loop;

  select count(*)
  into v_meta_count
  from catalog.meta_catalog_products;

  return jsonb_build_object(
    'success', true,
    'processed_products', v_processed_count,
    'meta_catalog_products_count', v_meta_count
  );
end;
$$;


--
-- Name: refresh_meta_catalog_product(bigint); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.refresh_meta_catalog_product(p_product_id bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public'
    AS $$
declare
  v_sale_price numeric;
  v_is_deleted boolean;
  v_product_name text;
  v_notes text;
  v_image_url text;
  v_brand_name text;
begin
  select
    coalesce(p.sale_price, 0),
    coalesce(p.is_deleted, true),

    coalesce(
      nullif(trim(p.public_name), ''),
      nullif(trim(p.short_name), ''),
      nullif(trim(p.name), '')
    ),

    nullif(trim(p.notes), ''),
    nullif(trim(p.image_url), ''),
    nullif(trim(b.name), '')
  into
    v_sale_price,
    v_is_deleted,
    v_product_name,
    v_notes,
    v_image_url,
    v_brand_name
  from catalog.products p
  left join catalog.brands b
    on b.id = p.brand_id
  where p.id = p_product_id;

  -- Se não existir, estiver deletado ou faltar dado obrigatório, remove do feed
  if not found
     or v_is_deleted = true
     or v_sale_price <= 0
     or v_product_name is null
     or v_notes is null
     or v_image_url is null
     or v_brand_name is null
  then
    delete from catalog.meta_catalog_products
    where product_id = p_product_id;

    return;
  end if;

  insert into catalog.meta_catalog_products (
    product_id,
    title,
    description,
    availability,
    condition,
    price,
    link,
    image_link,
    brand,
    updated_at
  )
  select
    p.id as product_id,

    coalesce(
      nullif(trim(p.public_name), ''),
      nullif(trim(p.short_name), ''),
      nullif(trim(p.name), '')
    ) as title,

    nullif(trim(p.notes), '') as description,

    case
      when p.is_active = true
       and p.is_deleted = false
       and coalesce(sb.quantity, 0) > 0
      then 'in stock'
      else 'out of stock'
    end as availability,

    'new' as condition,

    concat(
      trim(to_char(coalesce(p.sale_price, 0), 'FM999999999990.00')),
      ' BRL'
    ) as price,

    nullif(trim(p.image_url), '') as link,

    nullif(trim(p.image_url), '') as image_link,

    nullif(trim(b.name), '') as brand,

    now() as updated_at
  from catalog.products p
  left join inventory.stock_balances sb
    on sb.product_id = p.id
  left join catalog.brands b
    on b.id = p.brand_id
  where p.id = p_product_id
    and p.is_deleted = false
    and coalesce(p.sale_price, 0) > 0
    and coalesce(
      nullif(trim(p.public_name), ''),
      nullif(trim(p.short_name), ''),
      nullif(trim(p.name), '')
    ) is not null
    and nullif(trim(p.notes), '') is not null
    and nullif(trim(p.image_url), '') is not null
    and nullif(trim(b.name), '') is not null

  on conflict (product_id) do update set
    title = excluded.title,
    description = excluded.description,
    availability = excluded.availability,
    condition = excluded.condition,
    price = excluded.price,
    link = excluded.link,
    image_link = excluded.image_link,
    brand = excluded.brand,
    updated_at = now();
end;
$$;


--
-- Name: refresh_meta_catalog_products(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.refresh_meta_catalog_products() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_upserted_or_updated integer := 0;
  v_removed integer := 0;
begin
  insert into catalog.meta_catalog_products (
    product_id,
    title,
    description,
    availability,
    condition,
    price,
    link,
    image_link,
    brand,
    updated_at
  )
  select
    p.id as product_id,

    trim(p.code) as title,

    coalesce(
      nullif(trim(p.notes), ''),
      nullif(trim(p.description), ''),
      'Produto disponível'
    ) as description,

    case
      when p.is_active = true
       and p.is_deleted = false
       and coalesce(p.sale_price, 0) > 0
       and coalesce(trim(p.image_url), '') <> ''
      then 'in stock'
      else 'out of stock'
    end as availability,

    'new' as condition,

    trim(to_char(p.sale_price, 'FM9999999990.00')) || ' BRL' as price,

    coalesce(
      nullif(trim(p.image_url), ''),
      'https://example.com'
    ) as link,

    p.image_url as image_link,

    coalesce(
      nullif(trim(b.name), ''),
      'Sem marca'
    ) as brand,

    now() as updated_at

  from catalog.products p
  left join catalog.brands b
    on b.id = p.brand_id

  where p.is_deleted = false
    and p.is_service = false
    and coalesce(p.sale_price, 0) > 0
    and coalesce(trim(p.image_url), '') <> ''

  on conflict (product_id)
  do update set
    title = excluded.title,
    description = excluded.description,
    availability = excluded.availability,
    condition = excluded.condition,
    price = excluded.price,
    link = excluded.link,
    image_link = excluded.image_link,
    brand = excluded.brand,
    updated_at = now()
  where
    catalog.meta_catalog_products.title is distinct from excluded.title
    or catalog.meta_catalog_products.description is distinct from excluded.description
    or catalog.meta_catalog_products.availability is distinct from excluded.availability
    or catalog.meta_catalog_products.condition is distinct from excluded.condition
    or catalog.meta_catalog_products.price is distinct from excluded.price
    or catalog.meta_catalog_products.link is distinct from excluded.link
    or catalog.meta_catalog_products.image_link is distinct from excluded.image_link
    or catalog.meta_catalog_products.brand is distinct from excluded.brand;

  get diagnostics v_upserted_or_updated = row_count;

  delete from catalog.meta_catalog_products m
  where not exists (
    select 1
    from catalog.products p
    where p.id = m.product_id
      and p.is_deleted = false
      and p.is_service = false
      and coalesce(p.sale_price, 0) > 0
      and coalesce(trim(p.image_url), '') <> ''
  );

  get diagnostics v_removed = row_count;

  return jsonb_build_object(
    'success', true,
    'inserted_or_updated', v_upserted_or_updated,
    'removed', v_removed,
    'refreshed_at', now()
  );
end;
$$;


--
-- Name: resolve_abacatepay_cart_items(jsonb); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.resolve_abacatepay_cart_items(p_items jsonb) RETURNS TABLE(product_id bigint, quantity numeric, meta_item_price numeric, product_name text, product_description text, image_url text, sale_price numeric, price_cents integer, abacate_product_id text, abacate_external_id text, abacate_price_cents integer, needs_abacate_create boolean, price_changed boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
  with raw_items as (
    select
      (item ->> 'productRetailerId')::bigint as product_id,
      coalesce((item ->> 'quantity')::numeric, 1) as quantity,
      (item ->> 'itemPrice')::numeric as meta_item_price
    from jsonb_array_elements(p_items) item
  ),

  grouped_items as (
    select
      product_id,
      sum(quantity) as quantity,
      max(meta_item_price) as meta_item_price
    from raw_items
    group by product_id
  )

  select
    p.id as product_id,
    gi.quantity,
    gi.meta_item_price,

    p.name as product_name,
    coalesce(p.description, p.notes, p.name) as product_description,
    p.image_url,

    p.sale_price,
    (p.sale_price * 100)::integer as price_cents,

    ap.abacate_product_id,
    ap.abacate_external_id,
    ap.price_cents as abacate_price_cents,

    case
      when ap.abacate_product_id is null then true
      when ap.price_cents <> (p.sale_price * 100)::integer then true
      else false
    end as needs_abacate_create,

    case
      when ap.abacate_product_id is not null
       and ap.price_cents <> (p.sale_price * 100)::integer
      then true
      else false
    end as price_changed

  from grouped_items gi
  join catalog.products p
    on p.id = gi.product_id
  left join catalog.abacatepay_products ap
    on ap.product_id = p.id
   and ap.is_current = true
  where p.is_active = true
    and p.is_deleted = false
    and p.sale_price > 0;
$$;


--
-- Name: save_abacatepay_product_response(bigint, jsonb); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.save_abacatepay_product_response(p_product_id bigint, p_response jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_data jsonb;
  v_abacate_product_id text;
  v_external_id text;
  v_name text;
  v_description text;
  v_image_url text;
  v_price_cents integer;
  v_currency text;
  v_status text;
  v_existing_id bigint;
  v_inserted_id bigint;
begin
  if p_product_id is null then
    raise exception 'p_product_id é obrigatório';
  end if;

  if p_response is null then
    raise exception 'p_response é obrigatório';
  end if;

  if coalesce((p_response ->> 'success')::boolean, false) is not true then
    raise exception 'Resposta da AbacatePay sem sucesso: %', p_response ->> 'error';
  end if;

  v_data := p_response -> 'data';

  if v_data is null then
    raise exception 'p_response.data não encontrado';
  end if;

  v_abacate_product_id := v_data ->> 'id';
  v_external_id := v_data ->> 'externalId';
  v_name := coalesce(v_data ->> 'name', 'Produto ' || p_product_id::text);
  v_description := v_data ->> 'description';
  v_image_url := v_data ->> 'imageUrl';
  v_price_cents := (v_data ->> 'price')::integer;
  v_currency := coalesce(v_data ->> 'currency', 'BRL');
  v_status := lower(coalesce(v_data ->> 'status', 'active'));

  if v_abacate_product_id is null or v_abacate_product_id = '' then
    raise exception 'data.id da AbacatePay não encontrado';
  end if;

  if v_external_id is null or v_external_id = '' then
    raise exception 'data.externalId da AbacatePay não encontrado';
  end if;

  if v_price_cents is null or v_price_cents < 1 then
    raise exception 'data.price inválido na resposta da AbacatePay';
  end if;

  if not exists (
    select 1
    from catalog.products p
    where p.id = p_product_id
      and p.is_deleted = false
  ) then
    raise exception 'Produto % não encontrado em catalog.products', p_product_id;
  end if;

  select id
    into v_existing_id
  from catalog.abacatepay_products
  where abacate_product_id = v_abacate_product_id
  limit 1;

  if v_existing_id is not null then
    update catalog.abacatepay_products
    set
      product_id = p_product_id,
      abacate_external_id = v_external_id,
      name = v_name,
      description = v_description,
      image_url = v_image_url,
      price_cents = v_price_cents,
      currency = v_currency,
      status = v_status,
      is_current = true,
      raw_response = p_response
    where id = v_existing_id;

    update catalog.abacatepay_products
    set is_current = false,
        status = 'inactive'
    where product_id = p_product_id
      and id <> v_existing_id
      and is_current = true;

    return jsonb_build_object(
      'success', true,
      'action', 'updated_existing',
      'id', v_existing_id,
      'product_id', p_product_id,
      'abacate_product_id', v_abacate_product_id,
      'abacate_external_id', v_external_id,
      'price_cents', v_price_cents,
      'currency', v_currency,
      'status', v_status,
      'is_current', true
    );
  end if;

  update catalog.abacatepay_products
  set is_current = false,
      status = 'inactive'
  where product_id = p_product_id
    and is_current = true;

  insert into catalog.abacatepay_products (
    product_id,
    abacate_product_id,
    abacate_external_id,
    name,
    description,
    image_url,
    price_cents,
    currency,
    is_current,
    status,
    raw_response
  )
  values (
    p_product_id,
    v_abacate_product_id,
    v_external_id,
    v_name,
    v_description,
    v_image_url,
    v_price_cents,
    v_currency,
    true,
    v_status,
    p_response
  )
  returning id into v_inserted_id;

  return jsonb_build_object(
    'success', true,
    'action', 'inserted',
    'id', v_inserted_id,
    'product_id', p_product_id,
    'abacate_product_id', v_abacate_product_id,
    'abacate_external_id', v_external_id,
    'price_cents', v_price_cents,
    'currency', v_currency,
    'status', v_status,
    'is_current', true
  );
end;
$$;


--
-- Name: save_abacatepay_shipping_product_response(numeric, jsonb); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.save_abacatepay_shipping_product_response(p_shipping_value numeric, p_response jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_data jsonb;
  v_price_cents integer;
  v_abacate_product_id text;
  v_external_id text;
  v_existing_id bigint;
begin
  if p_shipping_value is null or p_shipping_value <= 0 then
    raise exception 'p_shipping_value inválido';
  end if;

  if coalesce((p_response ->> 'success')::boolean, false) is not true then
    raise exception 'Resposta AbacatePay sem sucesso: %', p_response ->> 'error';
  end if;

  v_data := p_response -> 'data';
  v_price_cents := (v_data ->> 'price')::integer;
  v_abacate_product_id := v_data ->> 'id';
  v_external_id := v_data ->> 'externalId';

  select id into v_existing_id
  from catalog.abacatepay_shipping_products
  where abacate_product_id = v_abacate_product_id
     or price_cents = v_price_cents
  limit 1;

  if v_existing_id is not null then
    update catalog.abacatepay_shipping_products
    set
      shipping_value = p_shipping_value,
      price_cents = v_price_cents,
      abacate_product_id = v_abacate_product_id,
      abacate_external_id = v_external_id,
      is_current = true,
      raw_response = p_response,
      updated_at = now()
    where id = v_existing_id;

    return jsonb_build_object('success', true, 'action', 'updated', 'id', v_existing_id);
  end if;

  insert into catalog.abacatepay_shipping_products (
    shipping_value,
    price_cents,
    abacate_product_id,
    abacate_external_id,
    is_current,
    raw_response
  )
  values (
    p_shipping_value,
    v_price_cents,
    v_abacate_product_id,
    v_external_id,
    true,
    p_response
  );

  return jsonb_build_object('success', true, 'action', 'inserted');
end;
$$;


--
-- Name: search_product_embedding(extensions.vector, double precision, integer); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.search_product_embedding(p_query_embedding extensions.vector, p_min_similarity double precision DEFAULT 0.20, p_limit integer DEFAULT 15) RETURNS TABLE(product_id bigint, product_name text, description text, original_description text, price numeric, brand_name text, similarity double precision)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public', 'extensions'
    AS $$
  select
    pe.product_id,

    coalesce(
      nullif(p.public_name, ''),
      nullif(p.short_name, ''),
      nullif(p.name, '')
    ) as product_name,

    pe.description as description,
    p.description as original_description,

    pe.price,
    pe.brand_name,
    1 - (pe.embedding <=> p_query_embedding) as similarity

  from catalog.product_embedding pe

  join catalog.products p
    on p.id = pe.product_id

  where 1 - (pe.embedding <=> p_query_embedding) >= p_min_similarity

  order by pe.embedding <=> p_query_embedding asc

  limit p_limit;
$$;


--
-- Name: search_products(text, integer); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.search_products(p_search text DEFAULT NULL::text, p_limit integer DEFAULT 20) RETURNS TABLE(id bigint, code text, barcode text, name text, short_name text, public_name text, description text, notes text, product_type text, unit_type text, is_service boolean, cost_price numeric, margin_percent numeric, sale_price numeric, minimum_stock numeric, stock_quantity numeric, is_below_minimum boolean, supplier_id bigint, group_id bigint, brand_id bigint, brand_name text, image_url text, active_ingredient text, dosage text, volume text, route text, presentation text, display_order integer, is_active boolean, is_deleted boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'catalog', 'inventory', 'public'
    AS $$
  select
    p.id,
    p.code,
    p.barcode,
    p.name,
    p.short_name,
    p.public_name,
    p.description,
    p.notes,
    p.product_type,
    p.unit_type,
    p.is_service,
    p.cost_price,
    p.margin_percent,
    p.sale_price,
    p.minimum_stock,

    coalesce(sb.quantity, 0) as stock_quantity,

    case
      when coalesce(sb.quantity, 0) <= coalesce(p.minimum_stock, 0)
      then true
      else false
    end as is_below_minimum,

    p.supplier_id,
    p.group_id,
    p.brand_id,
    b.name as brand_name,
    p.image_url,
    p.active_ingredient,
    p.dosage,
    p.volume,
    p.route,
    p.presentation,
    p.display_order,
    p.is_active,
    p.is_deleted,
    p.created_at,
    p.updated_at

  from catalog.products p

  left join inventory.stock_balances sb
    on sb.product_id = p.id

  left join catalog.brands b
    on b.id = p.brand_id
   and coalesce(b.is_deleted, false) = false
   and coalesce(b.is_active, true) = true

  where coalesce(p.is_active, true) = true
    and coalesce(p.is_deleted, false) = false
    and (
      p_search is null
      or trim(p_search) = ''
      or p.name ilike '%' || trim(p_search) || '%'
      or coalesce(p.short_name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.public_name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.description, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.notes, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.code, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.barcode, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.active_ingredient, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.dosage, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.volume, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.route, '') ilike '%' || trim(p_search) || '%'
      or coalesce(p.presentation, '') ilike '%' || trim(p_search) || '%'
      or coalesce(b.name, '') ilike '%' || trim(p_search) || '%'
    )

  order by
    case
      when p.name ilike trim(p_search) || '%' then 1
      when coalesce(p.short_name, '') ilike trim(p_search) || '%' then 2
      when coalesce(p.public_name, '') ilike trim(p_search) || '%' then 3
      when coalesce(p.active_ingredient, '') ilike trim(p_search) || '%' then 4
      when p.name ilike '%' || trim(p_search) || '%' then 5
      when coalesce(p.short_name, '') ilike '%' || trim(p_search) || '%' then 6
      when coalesce(p.public_name, '') ilike '%' || trim(p_search) || '%' then 7
      when coalesce(p.description, '') ilike '%' || trim(p_search) || '%' then 8
      when coalesce(p.notes, '') ilike '%' || trim(p_search) || '%' then 9
      when coalesce(b.name, '') ilike '%' || trim(p_search) || '%' then 10
      else 99
    end asc,
    p.display_order asc nulls last,
    p.name asc

  limit greatest(coalesce(p_limit, 20), 1);
$$;


--
-- Name: set_abacatepay_products_updated_at(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.set_abacatepay_products_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: products; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.products (
    code text NOT NULL,
    barcode text,
    name text NOT NULL,
    product_type text DEFAULT 'normal'::text NOT NULL,
    unit_type text,
    is_service boolean DEFAULT false NOT NULL,
    cost_price numeric(14,2) DEFAULT 0 NOT NULL,
    margin_percent numeric(8,2) DEFAULT 0 NOT NULL,
    sale_price numeric(14,2) DEFAULT 0 NOT NULL,
    minimum_stock numeric(14,3) DEFAULT 0 NOT NULL,
    notes text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    supplier_id bigint,
    group_id bigint,
    id bigint NOT NULL,
    image_url text,
    description text,
    brand_id bigint,
    short_name text,
    public_name text,
    active_ingredient text,
    dosage text,
    volume text,
    route text,
    presentation text,
    display_order integer DEFAULT 0 NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: soft_delete_product(bigint); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.soft_delete_product(p_product_id bigint) RETURNS catalog.products
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_product catalog.products;
begin
  update catalog.products
  set
    is_deleted = true,
    is_active = false,
    updated_at = now()
  where id = p_product_id
    and is_deleted = false
  returning *
  into v_product;

  if v_product.id is null then
    raise exception 'Produto não encontrado ou já deletado: %', p_product_id;
  end if;

  return v_product;
end;
$$;


--
-- Name: trg_refresh_meta_catalog_brand(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.trg_refresh_meta_catalog_brand() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  v_product_id bigint;
begin
  for v_product_id in
    select p.id
    from catalog.products p
    where p.brand_id = new.id
  loop
    perform catalog.refresh_meta_catalog_product(v_product_id);
  end loop;

  return new;
end;
$$;


--
-- Name: trg_refresh_meta_catalog_product(); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.trg_refresh_meta_catalog_product() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  perform catalog.refresh_meta_catalog_product(new.id);
  return new;
end;
$$;


--
-- Name: update_minimum_stock_service_role(bigint, numeric); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.update_minimum_stock_service_role(product_id bigint, minimum_stock numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
BEGIN
    UPDATE catalog.products p
    SET minimum_stock = update_minimum_stock_service_role.minimum_stock,
        updated_at = NOW()
    WHERE p.id = update_minimum_stock_service_role.product_id;
END;
$$;


--
-- Name: update_product(bigint, text, text, numeric, numeric, bigint, bigint); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.update_product(p_id bigint, p_code text, p_name text, p_cost_price numeric, p_margin_percent numeric, p_group_id bigint, p_supplier_id bigint) RETURNS TABLE(id bigint, code text, name text, supplier_id bigint, group_id bigint, cost_price numeric, margin_percent numeric, sale_price numeric, is_active boolean, is_deleted boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
declare
  v_sale_price numeric;
begin
  if not exists (
    select 1
    from catalog.products pr
    where pr.id = p_id
      and pr.is_deleted = false
  ) then
    raise exception 'Product not found: %', p_id;
  end if;

  if exists (
    select 1
    from catalog.products pr
    where pr.code = p_code
      and pr.id <> p_id
  ) then
    raise exception 'Product code already exists: %', p_code;
  end if;

  v_sale_price := coalesce(p_cost_price, 0) * (1 + coalesce(p_margin_percent, 0) / 100.0);

  update catalog.products pr
  set
    code = p_code,
    name = p_name,
    supplier_id = p_supplier_id,
    group_id = p_group_id,
    cost_price = coalesce(p_cost_price, 0),
    margin_percent = coalesce(p_margin_percent, 0),
    sale_price = v_sale_price,
    updated_at = now()
  where pr.id = p_id;

  return query
  select
    pr.id,
    pr.code,
    pr.name,
    pr.supplier_id,
    pr.group_id,
    pr.cost_price,
    pr.margin_percent,
    pr.sale_price,
    pr.is_active,
    pr.is_deleted,
    pr.created_at,
    pr.updated_at
  from catalog.products pr
  where pr.id = p_id;
end;
$$;


--
-- Name: update_product(bigint, text, text, bigint, bigint, numeric, numeric, text, bigint, text, text, text, boolean, numeric, text, text, boolean, integer, text, integer, boolean, text); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.update_product(id bigint, code text DEFAULT NULL::text, name text DEFAULT NULL::text, supplier_id bigint DEFAULT NULL::bigint, group_id bigint DEFAULT NULL::bigint, cost_price numeric DEFAULT NULL::numeric, margin_percent numeric DEFAULT NULL::numeric, description text DEFAULT NULL::text, brand_id bigint DEFAULT NULL::bigint, barcode text DEFAULT NULL::text, product_type text DEFAULT NULL::text, unit_type text DEFAULT NULL::text, is_service boolean DEFAULT NULL::boolean, minimum_stock numeric DEFAULT NULL::numeric, notes text DEFAULT NULL::text, image_url text DEFAULT NULL::text, is_active boolean DEFAULT NULL::boolean, replenishment_interval_days integer DEFAULT NULL::integer, replenishment_cadence_label text DEFAULT NULL::text, replenishment_reminder_lead_days integer DEFAULT NULL::integer, replenishment_is_recurring boolean DEFAULT NULL::boolean, replenishment_notes text DEFAULT NULL::text) RETURNS SETOF catalog.products
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
begin
  if not exists (
    select 1
    from catalog.products pr
    where pr.id = update_product.id
      and pr.is_deleted = false
  ) then
    raise exception 'Product not found: %', update_product.id;
  end if;

  if update_product.code is not null and exists (
    select 1
    from catalog.products pr
    where lower(pr.code) = lower(update_product.code)
      and pr.id <> update_product.id
      and pr.is_deleted = false
  ) then
    raise exception 'Product code already exists: %', update_product.code;
  end if;

  update catalog.products pr
  set
    code = coalesce(update_product.code, pr.code),
    name = coalesce(update_product.name, pr.name),
    supplier_id = coalesce(update_product.supplier_id, pr.supplier_id),
    group_id = coalesce(update_product.group_id, pr.group_id),
    cost_price = coalesce(update_product.cost_price, pr.cost_price),
    margin_percent = coalesce(update_product.margin_percent, pr.margin_percent),
    sale_price =
      coalesce(update_product.cost_price, pr.cost_price)
      * (1 + coalesce(update_product.margin_percent, pr.margin_percent) / 100.0),
    description = coalesce(update_product.description, pr.description),
    brand_id = coalesce(update_product.brand_id, pr.brand_id),
    barcode = coalesce(update_product.barcode, pr.barcode),
    product_type = coalesce(update_product.product_type, pr.product_type),
    unit_type = coalesce(update_product.unit_type, pr.unit_type),
    is_service = coalesce(update_product.is_service, pr.is_service),
    minimum_stock = coalesce(update_product.minimum_stock, pr.minimum_stock),
    notes = coalesce(update_product.notes, pr.notes),
    image_url = coalesce(update_product.image_url, pr.image_url),
    is_active = coalesce(update_product.is_active, pr.is_active),
    updated_at = now()
  where pr.id = update_product.id;

  -- Upsert replenishment defaults only when the caller provided meaningful data
  -- (an interval, a cadence label, or notes). This avoids creating empty rows on
  -- a plain product edit.
  if nullif(update_product.replenishment_interval_days, 0) is not null
     or nullif(btrim(coalesce(update_product.replenishment_cadence_label, '')), '') is not null
     or nullif(btrim(coalesce(update_product.replenishment_notes, '')), '') is not null
  then
    insert into catalog.product_replenishment (
      product_id,
      interval_days,
      cadence_label,
      reminder_lead_days,
      is_recurring,
      notes,
      updated_at
    ) values (
      update_product.id,
      nullif(update_product.replenishment_interval_days, 0),
      nullif(btrim(update_product.replenishment_cadence_label), ''),
      coalesce(update_product.replenishment_reminder_lead_days, 7),
      coalesce(update_product.replenishment_is_recurring, true),
      nullif(btrim(update_product.replenishment_notes), ''),
      now()
    )
    on conflict (product_id) do update set
      interval_days = coalesce(
        nullif(update_product.replenishment_interval_days, 0),
        catalog.product_replenishment.interval_days
      ),
      cadence_label = coalesce(
        nullif(btrim(update_product.replenishment_cadence_label), ''),
        catalog.product_replenishment.cadence_label
      ),
      reminder_lead_days = coalesce(
        update_product.replenishment_reminder_lead_days,
        catalog.product_replenishment.reminder_lead_days
      ),
      is_recurring = coalesce(
        update_product.replenishment_is_recurring,
        catalog.product_replenishment.is_recurring
      ),
      notes = coalesce(
        nullif(btrim(update_product.replenishment_notes), ''),
        catalog.product_replenishment.notes
      ),
      updated_at = now();
  end if;

  return query
  select *
  from catalog.products pr
  where pr.id = update_product.id;
end;
$$;


--
-- Name: update_product1(bigint, text, text, bigint, bigint, numeric, numeric, numeric, text, bigint, text, text, text, boolean, numeric, text, text, boolean, integer, text, integer, boolean, text); Type: FUNCTION; Schema: catalog; Owner: -
--

CREATE FUNCTION catalog.update_product1(id bigint, code text, name text, supplier_id bigint, group_id bigint, cost_price numeric, sale_price numeric, margin_percent numeric, description text, brand_id bigint, barcode text, product_type text, unit_type text, is_service boolean, minimum_stock numeric, notes text, image_url text, is_active boolean, replenishment_interval_days integer, replenishment_cadence_label text, replenishment_reminder_lead_days integer, replenishment_is_recurring boolean, replenishment_notes text) RETURNS SETOF catalog.products
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'catalog', 'public'
    AS $$
BEGIN

  IF NOT EXISTS (
    SELECT 1
    FROM catalog.products pr
    WHERE pr.id = update_product1.id
      AND pr.is_deleted = false
  ) THEN
    RAISE EXCEPTION 'Product not found: %', update_product1.id;
  END IF;

  IF update_product1.code IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM catalog.products pr
       WHERE lower(pr.code) = lower(update_product1.code)
         AND pr.id <> update_product1.id
         AND pr.is_deleted = false
     )
  THEN
    RAISE EXCEPTION 'Product code already exists: %', update_product1.code;
  END IF;

  UPDATE catalog.products pr
  SET
    code = COALESCE(update_product1.code, pr.code),
    name = COALESCE(update_product1.name, pr.name),
    supplier_id = COALESCE(update_product1.supplier_id, pr.supplier_id),
    group_id = COALESCE(update_product1.group_id, pr.group_id),
    cost_price = COALESCE(update_product1.cost_price, pr.cost_price),
    sale_price = COALESCE(update_product1.sale_price, pr.sale_price),
    margin_percent = COALESCE(update_product1.margin_percent, pr.margin_percent),
    description = COALESCE(update_product1.description, pr.description),
    brand_id = COALESCE(update_product1.brand_id, pr.brand_id),
    barcode = COALESCE(update_product1.barcode, pr.barcode),
    product_type = COALESCE(update_product1.product_type, pr.product_type),
    unit_type = COALESCE(update_product1.unit_type, pr.unit_type),
    is_service = COALESCE(update_product1.is_service, pr.is_service),
    minimum_stock = COALESCE(update_product1.minimum_stock, pr.minimum_stock),
    notes = COALESCE(update_product1.notes, pr.notes),
    image_url = COALESCE(update_product1.image_url, pr.image_url),
    is_active = COALESCE(update_product1.is_active, pr.is_active),
    updated_at = now()
  WHERE pr.id = update_product1.id;

  IF
    NULLIF(update_product1.replenishment_interval_days, 0) IS NOT NULL
    OR NULLIF(
      BTRIM(COALESCE(update_product1.replenishment_cadence_label, '')),
      ''
    ) IS NOT NULL
    OR NULLIF(
      BTRIM(COALESCE(update_product1.replenishment_notes, '')),
      ''
    ) IS NOT NULL
  THEN

    INSERT INTO catalog.product_replenishment (
      product_id,
      interval_days,
      cadence_label,
      reminder_lead_days,
      is_recurring,
      notes,
      updated_at
    )
    VALUES (
      update_product1.id,
      NULLIF(update_product1.replenishment_interval_days, 0),
      NULLIF(
        BTRIM(update_product1.replenishment_cadence_label),
        ''
      ),
      COALESCE(
        update_product1.replenishment_reminder_lead_days,
        7
      ),
      COALESCE(
        update_product1.replenishment_is_recurring,
        true
      ),
      NULLIF(
        BTRIM(update_product1.replenishment_notes),
        ''
      ),
      now()
    )
    ON CONFLICT (product_id)
    DO UPDATE SET
      interval_days = COALESCE(
        EXCLUDED.interval_days,
        catalog.product_replenishment.interval_days
      ),
      cadence_label = COALESCE(
        EXCLUDED.cadence_label,
        catalog.product_replenishment.cadence_label
      ),
      reminder_lead_days = COALESCE(
        EXCLUDED.reminder_lead_days,
        catalog.product_replenishment.reminder_lead_days
      ),
      is_recurring = COALESCE(
        EXCLUDED.is_recurring,
        catalog.product_replenishment.is_recurring
      ),
      notes = COALESCE(
        EXCLUDED.notes,
        catalog.product_replenishment.notes
      ),
      updated_at = now();

  END IF;

  RETURN QUERY
  SELECT pr.*
  FROM catalog.products pr
  WHERE pr.id = update_product1.id;

END;
$$;


--
-- Name: check_client_by_phone(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.check_client_by_phone(phone text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
    v_client RECORD;
    v_phone_normalized TEXT;
BEGIN
    -- mantém apenas números
    v_phone_normalized := regexp_replace(phone, '\D', '', 'g');

    SELECT *
    INTO v_client
    FROM contacts.clients c
    WHERE regexp_replace(c.phone, '\D', '', 'g') = v_phone_normalized
    LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'success', true,
            'registered', true,
            'client', to_jsonb(v_client)
        );
    END IF;

    RETURN jsonb_build_object(
        'success', true,
        'registered', false,
        'client', NULL
    );
END;
$$;


--
-- Name: athletes; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.athletes (
    id bigint NOT NULL,
    name text NOT NULL,
    product_brands text[] DEFAULT '{}'::text[] NOT NULL,
    barter_total_cost numeric(12,2) DEFAULT 0 NOT NULL,
    sponsorship_expiration_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    profile_type contacts.athlete_profile_type DEFAULT 'athlete'::contacts.athlete_profile_type NOT NULL,
    CONSTRAINT athletes_barter_total_cost_check CHECK ((barter_total_cost >= (0)::numeric))
);


--
-- Name: create_athlete(text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_athlete(p_name text, p_product_brands text, p_barter_total_cost text, p_sponsorship_expiration_date text, p_is_active text DEFAULT 'true'::text, p_profile_type text DEFAULT 'athlete'::text) RETURNS contacts.athletes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_athlete contacts.athletes;
  v_profile_type contacts.athlete_profile_type;
BEGIN

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Nome é obrigatório';
  END IF;

  --------------------------------------------------
  -- Tipo
  --------------------------------------------------

  BEGIN
    v_profile_type :=
      lower(trim(COALESCE(p_profile_type, 'athlete')))
      ::contacts.athlete_profile_type;
  EXCEPTION
    WHEN invalid_text_representation THEN
      RAISE EXCEPTION
        'Tipo inválido. Valores permitidos: athlete, influencer';
  END;

  --------------------------------------------------
  -- Insert
  --------------------------------------------------

  INSERT INTO contacts.athletes (
    name,
    profile_type,
    product_brands,
    barter_total_cost,
    sponsorship_expiration_date,
    is_active
  )
  VALUES (
    trim(p_name),

    v_profile_type,

    CASE
      WHEN p_product_brands IS NULL
        OR trim(p_product_brands) = ''
      THEN '{}'::text[]

      ELSE ARRAY(
        SELECT jsonb_array_elements_text(
          p_product_brands::jsonb
        )
      )
    END,

    COALESCE(
      NULLIF(trim(p_barter_total_cost), '')::numeric,
      0
    ),

    NULLIF(
      trim(COALESCE(p_sponsorship_expiration_date, '')),
      ''
    )::date,

    COALESCE(
      NULLIF(trim(p_is_active), '')::boolean,
      true
    )
  )
  RETURNING *
  INTO v_athlete;

  RETURN v_athlete;

EXCEPTION
  WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Dados inválidos para criação do cadastro';
END;
$$;


--
-- Name: athlete_leads; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.athlete_leads (
    id bigint NOT NULL,
    athlete_id bigint NOT NULL,
    phone text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone
);


--
-- Name: create_athlete_lead(text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_athlete_lead(p_athlete_id text, p_phone text) RETURNS contacts.athlete_leads
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_phone text;
  v_athlete_id bigint;
  v_current_lead contacts.athlete_leads;
  v_new_lead contacts.athlete_leads;
BEGIN
  --------------------------------------------------
  -- Valida atleta
  --------------------------------------------------

  IF p_athlete_id IS NULL OR trim(p_athlete_id) = '' THEN
    RAISE EXCEPTION 'Atleta é obrigatório';
  END IF;

  v_athlete_id := p_athlete_id::bigint;


  --------------------------------------------------
  -- Normaliza telefone
  --------------------------------------------------

  v_phone := regexp_replace(
    COALESCE(p_phone, ''),
    '[^0-9]',
    '',
    'g'
  );

  IF v_phone = '' THEN
    RAISE EXCEPTION 'Telefone é obrigatório';
  END IF;


  --------------------------------------------------
  -- Confere atleta
  --------------------------------------------------

  IF NOT EXISTS (
    SELECT 1
    FROM contacts.athletes
    WHERE id = v_athlete_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Atleta não encontrado ou inativo';
  END IF;


  --------------------------------------------------
  -- Lock por telefone
  --------------------------------------------------

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_phone, 0)
  );


  --------------------------------------------------
  -- Procura vínculo ativo atual
  --------------------------------------------------

  SELECT al.*
  INTO v_current_lead
  FROM contacts.athlete_leads al
  WHERE regexp_replace(
          COALESCE(al.phone, ''),
          '[^0-9]',
          '',
          'g'
        ) = v_phone
    AND al.is_active = true
  ORDER BY al.created_at DESC
  LIMIT 1;


  --------------------------------------------------
  -- Já está vinculado ao mesmo atleta
  --------------------------------------------------

  IF v_current_lead.id IS NOT NULL
     AND v_current_lead.athlete_id = v_athlete_id
  THEN
    RETURN v_current_lead;
  END IF;


  --------------------------------------------------
  -- Fecha vínculo anterior
  --------------------------------------------------

  IF v_current_lead.id IS NOT NULL THEN

    UPDATE contacts.athlete_leads
    SET
      is_active = false,
      ended_at = now(),
      updated_at = now()
    WHERE id = v_current_lead.id;

  END IF;


  --------------------------------------------------
  -- Cria novo vínculo
  --------------------------------------------------

  INSERT INTO contacts.athlete_leads (
    athlete_id,
    phone,
    is_active,
    created_at,
    updated_at,
    ended_at
  )
  VALUES (
    v_athlete_id,
    v_phone,
    true,
    now(),
    now(),
    NULL
  )
  RETURNING *
  INTO v_new_lead;

  RETURN v_new_lead;


EXCEPTION
  WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'ID do atleta inválido';

END;
$$;


--
-- Name: clients; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.clients (
    contact_type_id bigint NOT NULL,
    seller_id bigint,
    full_name text NOT NULL,
    cpf text,
    birth_date date,
    email text,
    phone text,
    contact_source text,
    notes text,
    main_street text,
    main_number text,
    main_neighborhood text,
    main_city text,
    main_state text,
    main_zip_code text,
    main_complement text,
    delivery_street text,
    delivery_number text,
    delivery_neighborhood text,
    delivery_city text,
    delivery_state text,
    delivery_zip_code text,
    delivery_complement text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id bigint NOT NULL,
    sex text,
    weight numeric,
    height integer
);


--
-- Name: create_client(bigint, bigint, text, text, date, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, boolean); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_client(p_contact_type_id bigint, p_seller_id bigint DEFAULT NULL::bigint, p_full_name text DEFAULT NULL::text, p_cpf text DEFAULT NULL::text, p_birth_date date DEFAULT NULL::date, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_contact_source text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_main_street text DEFAULT NULL::text, p_main_number text DEFAULT NULL::text, p_main_neighborhood text DEFAULT NULL::text, p_main_city text DEFAULT NULL::text, p_main_state text DEFAULT NULL::text, p_main_zip_code text DEFAULT NULL::text, p_main_complement text DEFAULT NULL::text, p_delivery_street text DEFAULT NULL::text, p_delivery_number text DEFAULT NULL::text, p_delivery_neighborhood text DEFAULT NULL::text, p_delivery_city text DEFAULT NULL::text, p_delivery_state text DEFAULT NULL::text, p_delivery_zip_code text DEFAULT NULL::text, p_delivery_complement text DEFAULT NULL::text, p_is_active boolean DEFAULT true) RETURNS contacts.clients
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  v_client contacts.clients;
BEGIN
  INSERT INTO contacts.clients (
    contact_type_id,
    seller_id,
    full_name,
    cpf,
    birth_date,
    email,
    phone,
    contact_source,
    notes,
    main_street,
    main_number,
    main_neighborhood,
    main_city,
    main_state,
    main_zip_code,
    main_complement,
    delivery_street,
    delivery_number,
    delivery_neighborhood,
    delivery_city,
    delivery_state,
    delivery_zip_code,
    delivery_complement,
    is_active,
    created_at,
    updated_at
  )
  VALUES (
    p_contact_type_id,
    p_seller_id,
    p_full_name,
    p_cpf,
    p_birth_date,
    p_email,
    p_phone,
    p_contact_source,
    p_notes,
    p_main_street,
    p_main_number,
    p_main_neighborhood,
    p_main_city,
    p_main_state,
    p_main_zip_code,
    p_main_complement,
    p_delivery_street,
    p_delivery_number,
    p_delivery_neighborhood,
    p_delivery_city,
    p_delivery_state,
    p_delivery_zip_code,
    p_delivery_complement,
    COALESCE(p_is_active, true),
    now(),
    now()
  )
  RETURNING * INTO v_client;

  RETURN v_client;
END;
$$;


--
-- Name: contact_types; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.contact_types (
    name text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id bigint NOT NULL
);


--
-- Name: create_contact_type(text, text, boolean); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_contact_type(p_name text, p_description text DEFAULT NULL::text, p_is_active boolean DEFAULT true) RETURNS contacts.contact_types
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_contact_type contacts.contact_types;
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'name é obrigatório';
  END IF;

  INSERT INTO contacts.contact_types (
    name,
    description,
    is_active,
    created_at,
    updated_at
  )
  VALUES (
    p_name,
    p_description,
    COALESCE(p_is_active, true),
    now(),
    now()
  )
  RETURNING * INTO v_contact_type;

  RETURN v_contact_type;
END;
$$;


--
-- Name: create_or_update_client(bigint, bigint, text, text, date, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_or_update_client(p_contact_type_id bigint, p_seller_id bigint, p_full_name text, p_cpf text, p_birth_date date, p_email text, p_phone text, p_contact_source text, p_notes text, p_main_street text, p_main_number text, p_main_neighborhood text, p_main_city text, p_main_state text, p_main_zip_code text, p_main_complement text, p_delivery_street text, p_delivery_number text, p_delivery_neighborhood text, p_delivery_city text, p_delivery_state text, p_delivery_zip_code text, p_delivery_complement text) RETURNS contacts.clients
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
declare
  v_client contacts.clients;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Apenas service_role pode executar esta função';
  end if;

  if p_cpf is null or btrim(p_cpf) = '' then
    raise exception 'CPF é obrigatório para criar/atualizar o cliente';
  end if;

  update contacts.clients
     set contact_type_id       = coalesce(p_contact_type_id, contact_type_id),
         seller_id             = p_seller_id,
         full_name             = coalesce(p_full_name, full_name),
         cpf                   = p_cpf,
         birth_date            = p_birth_date,
         email                 = p_email,
         phone                 = p_phone,
         contact_source        = p_contact_source,
         notes                 = p_notes,
         main_street           = p_main_street,
         main_number           = p_main_number,
         main_neighborhood     = p_main_neighborhood,
         main_city             = p_main_city,
         main_state            = p_main_state,
         main_zip_code         = p_main_zip_code,
         main_complement       = p_main_complement,
         delivery_street       = p_delivery_street,
         delivery_number       = p_delivery_number,
         delivery_neighborhood = p_delivery_neighborhood,
         delivery_city         = p_delivery_city,
         delivery_state        = p_delivery_state,
         delivery_zip_code     = p_delivery_zip_code,
         delivery_complement   = p_delivery_complement,
         is_active             = true,
         updated_at            = now()
   where cpf = p_cpf
   returning * into v_client;

  if found then
    return v_client;
  end if;

  insert into contacts.clients (
    contact_type_id,
    seller_id,
    full_name,
    cpf,
    birth_date,
    email,
    phone,
    contact_source,
    notes,
    main_street,
    main_number,
    main_neighborhood,
    main_city,
    main_state,
    main_zip_code,
    main_complement,
    delivery_street,
    delivery_number,
    delivery_neighborhood,
    delivery_city,
    delivery_state,
    delivery_zip_code,
    delivery_complement,
    is_active,
    created_at,
    updated_at
  )
  values (
    coalesce(p_contact_type_id, 1),
    p_seller_id,
    coalesce(p_full_name, 'Sem nome'),
    p_cpf,
    p_birth_date,
    p_email,
    p_phone,
    p_contact_source,
    p_notes,
    p_main_street,
    p_main_number,
    p_main_neighborhood,
    p_main_city,
    p_main_state,
    p_main_zip_code,
    p_main_complement,
    p_delivery_street,
    p_delivery_number,
    p_delivery_neighborhood,
    p_delivery_city,
    p_delivery_state,
    p_delivery_zip_code,
    p_delivery_complement,
    true,
    now(),
    now()
  )
  returning * into v_client;

  return v_client;
end;
$$;


--
-- Name: suppliers; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.suppliers (
    id bigint NOT NULL,
    contact_type_id bigint,
    company_name text NOT NULL,
    trade_name text,
    document text,
    email text,
    phone text,
    contact_name text,
    contact_source text,
    notes text,
    street text,
    number text,
    neighborhood text,
    city text,
    state text,
    zip_code text,
    complement text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: create_or_update_supplier(bigint, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_or_update_supplier(p_contact_type_id bigint, p_company_name text, p_trade_name text, p_document text, p_email text, p_phone text, p_contact_name text, p_contact_source text, p_notes text, p_street text, p_number text, p_neighborhood text, p_city text, p_state text, p_zip_code text, p_complement text) RETURNS contacts.suppliers
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
declare
  v_supplier contacts.suppliers;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Apenas service_role pode executar esta função';
  end if;

  if p_document is null or btrim(p_document) = '' then
    raise exception 'Documento é obrigatório para criar/atualizar o fornecedor';
  end if;

  update contacts.suppliers
     set contact_type_id = coalesce(p_contact_type_id, contact_type_id),
         company_name    = coalesce(p_company_name, company_name),
         trade_name      = p_trade_name,
         document        = p_document,
         email           = p_email,
         phone           = p_phone,
         contact_name    = p_contact_name,
         contact_source  = p_contact_source,
         notes           = p_notes,
         street          = p_street,
         number          = p_number,
         neighborhood    = p_neighborhood,
         city            = p_city,
         state           = p_state,
         zip_code        = p_zip_code,
         complement      = p_complement,
         is_active       = true,
         updated_at      = now()
   where document = p_document
   returning * into v_supplier;

  if found then
    return v_supplier;
  end if;

  insert into contacts.suppliers (
    contact_type_id,
    company_name,
    trade_name,
    document,
    email,
    phone,
    contact_name,
    contact_source,
    notes,
    street,
    number,
    neighborhood,
    city,
    state,
    zip_code,
    complement,
    is_active,
    created_at,
    updated_at
  )
  values (
    coalesce(p_contact_type_id, 2),
    coalesce(p_company_name, 'Sem nome'),
    p_trade_name,
    p_document,
    p_email,
    p_phone,
    p_contact_name,
    p_contact_source,
    p_notes,
    p_street,
    p_number,
    p_neighborhood,
    p_city,
    p_state,
    p_zip_code,
    p_complement,
    true,
    now(),
    now()
  )
  returning * into v_supplier;

  return v_supplier;
end;
$$;


--
-- Name: create_partner_cash_payment(text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_partner_cash_payment(p_agreement_id text, p_partner_id text, p_account_id text, p_amount text, p_notes text DEFAULT NULL::text, p_user_id text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'finance', 'sessions_hub', 'public'
    AS $$
DECLARE
  ------------------------------------------------------------
  -- IDs
  ------------------------------------------------------------
  v_agreement_id bigint;
  v_partner_id bigint;
  v_account_id bigint;
  v_user_id uuid;

  ------------------------------------------------------------
  -- Valores
  ------------------------------------------------------------
  v_amount numeric(12,2);

  v_agreement_total numeric(12,2);
  v_paid_before numeric(12,2) := 0;
  v_balance_before numeric(12,2) := 0;
  v_balance_after numeric(12,2) := 0;

  v_account_opening_balance numeric(12,2);
  v_account_total_in numeric(12,2) := 0;
  v_account_total_out numeric(12,2) := 0;
  v_account_balance_before numeric(12,2) := 0;
  v_account_balance_after numeric(12,2) := 0;

  ------------------------------------------------------------
  -- Dados
  ------------------------------------------------------------
  v_partner_name text;
  v_profile_type contacts.athlete_profile_type;

  v_agreement_partner_id bigint;
  v_agreement_status text;

  v_account_name text;
  v_account_type text;
  v_account_active boolean;

  ------------------------------------------------------------
  -- Registros gerados
  ------------------------------------------------------------
  v_payment_id bigint;
  v_transaction_id bigint;

BEGIN

  ------------------------------------------------------------
  -- 1. agreement_id
  ------------------------------------------------------------

  BEGIN
    v_agreement_id :=
      NULLIF(BTRIM(COALESCE(p_agreement_id, '')), '')::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_agreement_id'
      );
  END;

  IF v_agreement_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_id_required'
    );
  END IF;


  ------------------------------------------------------------
  -- 2. partner_id
  ------------------------------------------------------------

  BEGIN
    v_partner_id :=
      NULLIF(BTRIM(COALESCE(p_partner_id, '')), '')::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_partner_id'
      );
  END;

  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_id_required'
    );
  END IF;


  ------------------------------------------------------------
  -- 3. account_id
  ------------------------------------------------------------

  BEGIN
    v_account_id :=
      NULLIF(BTRIM(COALESCE(p_account_id, '')), '')::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_account_id'
      );
  END;

  IF v_account_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'account_id_required'
    );
  END IF;


  ------------------------------------------------------------
  -- 4. amount
  ------------------------------------------------------------

  BEGIN
    v_amount :=
      ROUND(
        NULLIF(BTRIM(COALESCE(p_amount, '')), '')::numeric,
        2
      );
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_amount'
      );
  END;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'amount_must_be_positive'
    );
  END IF;


  ------------------------------------------------------------
  -- 5. Usuário opcional
  ------------------------------------------------------------

  IF NULLIF(BTRIM(COALESCE(p_user_id, '')), '') IS NOT NULL THEN

    BEGIN
      v_user_id := BTRIM(p_user_id)::uuid;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN jsonb_build_object(
          'success', false,
          'reason', 'invalid_user_id'
        );
    END;

    IF NOT EXISTS (
      SELECT 1
      FROM sessions_hub.users u
      WHERE u.id = v_user_id
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'user_not_found'
      );
    END IF;

  END IF;


  ------------------------------------------------------------
  -- 6. Parceiro
  ------------------------------------------------------------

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
      'reason', 'partner_not_found_or_inactive',
      'partner_id', v_partner_id
    );
  END IF;


  ------------------------------------------------------------
  -- 7. Trava acordo
  --
  -- Evita dois pagamentos simultâneos consumindo
  -- o mesmo saldo.
  ------------------------------------------------------------

  SELECT
    pa.partner_id,
    pa.total_amount,
    pa.status
  INTO
    v_agreement_partner_id,
    v_agreement_total,
    v_agreement_status
  FROM contacts.partner_agreements pa
  WHERE pa.id = v_agreement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_not_found',
      'agreement_id', v_agreement_id
    );
  END IF;


  ------------------------------------------------------------
  -- 8. Acordo pertence ao parceiro
  ------------------------------------------------------------

  IF v_agreement_partner_id <> v_partner_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_partner_mismatch',
      'agreement_id', v_agreement_id,
      'agreement_partner_id', v_agreement_partner_id,
      'requested_partner_id', v_partner_id
    );
  END IF;


  ------------------------------------------------------------
  -- 9. Acordo ativo
  ------------------------------------------------------------

  IF v_agreement_status <> 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_not_active',
      'agreement_id', v_agreement_id,
      'agreement_status', v_agreement_status
    );
  END IF;


  ------------------------------------------------------------
  -- 10. Saldo atual do acordo
  ------------------------------------------------------------

  SELECT
    COALESCE(SUM(pp.amount), 0)
  INTO
    v_paid_before
  FROM contacts.partner_payments pp
  WHERE pp.agreement_id = v_agreement_id
    AND pp.status = 'completed';


  v_agreement_total :=
    ROUND(COALESCE(v_agreement_total, 0), 2);

  v_paid_before :=
    ROUND(COALESCE(v_paid_before, 0), 2);

  v_balance_before :=
    ROUND(v_agreement_total - v_paid_before, 2);


  IF v_balance_before <= 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_without_balance',
      'agreement_id', v_agreement_id,
      'agreement_total', v_agreement_total,
      'already_paid', v_paid_before,
      'remaining_balance', v_balance_before
    );
  END IF;


  ------------------------------------------------------------
  -- 11. Pagamento não pode ultrapassar acordo
  ------------------------------------------------------------

  IF v_amount > v_balance_before THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'payment_exceeds_agreement_balance',
      'agreement_id', v_agreement_id,
      'agreement_total', v_agreement_total,
      'already_paid', v_paid_before,
      'remaining_balance', v_balance_before,
      'payment_amount', v_amount,
      'excess_amount',
        ROUND(v_amount - v_balance_before, 2)
    );
  END IF;


  ------------------------------------------------------------
  -- 12. Trava conta financeira
  ------------------------------------------------------------

  SELECT
    fa.name,
    fa.account_type,
    fa.opening_balance,
    fa.is_active
  INTO
    v_account_name,
    v_account_type,
    v_account_opening_balance,
    v_account_active
  FROM finance.accounts fa
  WHERE fa.id = v_account_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'financial_account_not_found',
      'account_id', v_account_id
    );
  END IF;


  IF v_account_active = false THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'financial_account_inactive',
      'account_id', v_account_id,
      'account_name', v_account_name
    );
  END IF;


  ------------------------------------------------------------
  -- 13. Calcula saldo atual da conta
  ------------------------------------------------------------

  SELECT
    COALESCE(
      SUM(ft.amount)
        FILTER (
          WHERE ft.transaction_type = 'in'
        ),
      0
    ),
    COALESCE(
      SUM(ft.amount)
        FILTER (
          WHERE ft.transaction_type = 'out'
        ),
      0
    )
  INTO
    v_account_total_in,
    v_account_total_out
  FROM finance.transactions ft
  WHERE ft.account_id = v_account_id;


  v_account_balance_before :=
    ROUND(
      COALESCE(v_account_opening_balance, 0)
      +
      COALESCE(v_account_total_in, 0)
      -
      COALESCE(v_account_total_out, 0),
      2
    );


  ------------------------------------------------------------
  -- 14. Conta precisa ter saldo suficiente
  ------------------------------------------------------------

  IF v_amount > v_account_balance_before THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'insufficient_financial_account_balance',

      'account_id',
        v_account_id,

      'account_name',
        v_account_name,

      'account_balance',
        v_account_balance_before,

      'payment_amount',
        v_amount,

      'missing_amount',
        ROUND(
          v_amount - v_account_balance_before,
          2
        )
    );
  END IF;


  ------------------------------------------------------------
  -- 15. Cria pagamento do parceiro
  ------------------------------------------------------------

  INSERT INTO contacts.partner_payments (
    partner_id,
    agreement_id,
    payment_type,
    amount,
    status,
    notes,
    cash_account_id
  )
  VALUES (
    v_partner_id,
    v_agreement_id,
    'cash',
    v_amount,
    'completed',
    NULLIF(BTRIM(COALESCE(p_notes, '')), ''),
    v_account_id
  )
  RETURNING id
  INTO v_payment_id;


  ------------------------------------------------------------
  -- 16. Cria saída financeira
  ------------------------------------------------------------

  INSERT INTO finance.transactions (
    account_id,
    transaction_type,
    amount,
    category,
    reference_type,
    reference_id,
    description,
    user_id,
    occurred_at
  )
  VALUES (
    v_account_id,
    'out',
    v_amount,
    'partner_payment',
    'partner_payment',
    v_payment_id,

    COALESCE(
      NULLIF(BTRIM(COALESCE(p_notes, '')), ''),
      'Pagamento em dinheiro para parceiro'
    ),

    v_user_id,
    now()
  )
  RETURNING id
  INTO v_transaction_id;


  ------------------------------------------------------------
  -- 17. Liga transação financeira ao pagamento
  ------------------------------------------------------------

  UPDATE contacts.partner_payments
  SET
    financial_transaction_id = v_transaction_id,
    updated_at = now()
  WHERE id = v_payment_id;


  ------------------------------------------------------------
  -- 18. Calcula novos saldos
  ------------------------------------------------------------

  v_balance_after :=
    ROUND(
      v_balance_before - v_amount,
      2
    );

  v_account_balance_after :=
    ROUND(
      v_account_balance_before - v_amount,
      2
    );


  ------------------------------------------------------------
  -- 19. Conclui acordo se zerar
  ------------------------------------------------------------

  IF v_balance_after = 0 THEN

    UPDATE contacts.partner_agreements
    SET
      status = 'completed',
      updated_at = now()
    WHERE id = v_agreement_id;

  ELSE

    UPDATE contacts.partner_agreements
    SET
      updated_at = now()
    WHERE id = v_agreement_id;

  END IF;


  ------------------------------------------------------------
  -- 20. Retorno
  ------------------------------------------------------------

  RETURN jsonb_build_object(
    'success', true,

    'reason',
      'partner_cash_payment_created',

    'payment_id',
      v_payment_id,

    'payment_type',
      'cash',

    'financial_transaction_id',
      v_transaction_id,

    'partner',
      jsonb_build_object(
        'id',
          v_partner_id,

        'name',
          v_partner_name,

        'profile_type',
          v_profile_type::text
      ),

    'agreement',
      jsonb_build_object(
        'id',
          v_agreement_id,

        'total_amount',
          v_agreement_total,

        'paid_before',
          v_paid_before,

        'balance_before',
          v_balance_before,

        'payment_amount',
          v_amount,

        'balance_after',
          v_balance_after,

        'status',
          CASE
            WHEN v_balance_after = 0
              THEN 'completed'
            ELSE 'active'
          END
      ),

    'financial_account',
      jsonb_build_object(
        'id',
          v_account_id,

        'name',
          v_account_name,

        'type',
          v_account_type,

        'balance_before',
          v_account_balance_before,

        'payment_amount',
          v_amount,

        'balance_after',
          v_account_balance_after
      )
  );


EXCEPTION
  WHEN unique_violation THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'financial_transaction_conflict'
    );

  WHEN OTHERS THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'unexpected_error',
      'message', SQLERRM
    );

END;
$$;


--
-- Name: create_partner_product_payment(text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_partner_product_payment(p_agreement_id text, p_partner_id text, p_items text, p_notes text DEFAULT NULL::text, p_user_id text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'catalog', 'inventory', 'sessions_hub', 'public'
    AS $$
DECLARE
  v_agreement_id bigint;
  v_partner_id bigint;
  v_user_id uuid;

  v_partner_name text;
  v_profile_type contacts.athlete_profile_type;

  v_agreement_partner_id bigint;
  v_agreement_total numeric;
  v_agreement_status text;

  v_paid_before numeric := 0;
  v_balance_before numeric := 0;
  v_balance_after numeric := 0;

  v_items_json jsonb;
  v_normalized_items jsonb := '[]'::jsonb;
  v_resolved_items jsonb := '[]'::jsonb;

  v_item jsonb;
  v_resolved_item jsonb;

  v_product_id bigint;
  v_product_name text;

  v_brand_id bigint;
  v_brand_name text;

  v_quantity numeric;
  v_cost_price numeric;
  v_stock_quantity numeric;

  v_line_total numeric;
  v_payment_amount numeric := 0;

  v_product_active boolean;
  v_product_deleted boolean;
  v_product_service boolean;

  v_payment_id bigint;
  v_movement_type_id bigint;

BEGIN

  -- =========================================================
  -- 1. Valida agreement_id
  -- =========================================================

  BEGIN
    v_agreement_id :=
      NULLIF(
        BTRIM(COALESCE(p_agreement_id, '')),
        ''
      )::bigint;

  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_agreement_id'
      );
  END;

  IF v_agreement_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_id_required'
    );
  END IF;


  -- =========================================================
  -- 2. Valida partner_id
  -- =========================================================

  BEGIN
    v_partner_id :=
      NULLIF(
        BTRIM(COALESCE(p_partner_id, '')),
        ''
      )::bigint;

  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_partner_id'
      );
  END;

  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_id_required'
    );
  END IF;


  -- =========================================================
  -- 3. Valida user_id opcional
  -- =========================================================

  IF NULLIF(
       BTRIM(COALESCE(p_user_id, '')),
       ''
     ) IS NOT NULL
  THEN

    BEGIN
      v_user_id := BTRIM(p_user_id)::uuid;

    EXCEPTION
      WHEN OTHERS THEN
        RETURN jsonb_build_object(
          'success', false,
          'reason', 'invalid_user_id'
        );
    END;

    IF NOT EXISTS (
      SELECT 1
      FROM sessions_hub.users u
      WHERE u.id = v_user_id
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'user_not_found'
      );
    END IF;

  ELSE
    v_user_id := NULL;
  END IF;


  -- =========================================================
  -- 4. Converte e valida p_items
  -- =========================================================

  BEGIN
    v_items_json := p_items::jsonb;

  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_items_json'
      );
  END;

  IF jsonb_typeof(v_items_json) <> 'array' THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'items_must_be_array'
    );
  END IF;

  IF jsonb_array_length(v_items_json) = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'items_required'
    );
  END IF;


  -- =========================================================
  -- 5. Normaliza os itens
  -- =========================================================

  FOR v_item IN
    SELECT value
    FROM jsonb_array_elements(v_items_json)
  LOOP

    IF jsonb_typeof(v_item) <> 'object' THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_item_format'
      );
    END IF;

    BEGIN

      v_product_id :=
        NULLIF(
          BTRIM(v_item ->> 'product_id'),
          ''
        )::bigint;

      v_quantity :=
        NULLIF(
          BTRIM(v_item ->> 'quantity'),
          ''
        )::numeric;

    EXCEPTION
      WHEN OTHERS THEN
        RETURN jsonb_build_object(
          'success', false,
          'reason', 'invalid_item_values',
          'item', v_item
        );
    END;

    IF v_product_id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'product_id_required'
      );
    END IF;

    IF v_quantity IS NULL OR v_quantity <= 0 THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_product_quantity',
        'product_id', v_product_id
      );
    END IF;

    v_normalized_items :=
      v_normalized_items ||
      jsonb_build_array(
        jsonb_build_object(
          'product_id', v_product_id,
          'quantity', v_quantity
        )
      );

  END LOOP;


  -- =========================================================
  -- 6. Valida parceiro
  -- =========================================================

  SELECT
    a.name,
    a.profile_type
  INTO
    v_partner_name,
    v_profile_type
  FROM contacts.athletes a
  WHERE a.id = v_partner_id
    AND COALESCE(a.is_active, true) = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_not_found_or_inactive',
      'partner_id', v_partner_id
    );
  END IF;


  -- =========================================================
  -- 7. Busca e trava o acordo
  -- =========================================================

  SELECT
    pa.partner_id,
    pa.total_amount,
    pa.status
  INTO
    v_agreement_partner_id,
    v_agreement_total,
    v_agreement_status
  FROM contacts.partner_agreements pa
  WHERE pa.id = v_agreement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_not_found',
      'agreement_id', v_agreement_id
    );
  END IF;


  -- =========================================================
  -- 8. Valida se o acordo pertence ao parceiro
  -- =========================================================

  IF v_agreement_partner_id <> v_partner_id THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_partner_mismatch',
      'agreement_id', v_agreement_id,
      'agreement_partner_id', v_agreement_partner_id,
      'requested_partner_id', v_partner_id
    );
  END IF;


  -- =========================================================
  -- 9. Acordo precisa estar ativo
  -- =========================================================

  IF v_agreement_status <> 'active' THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_not_active',
      'agreement_id', v_agreement_id,
      'agreement_status', v_agreement_status
    );
  END IF;


  -- =========================================================
  -- 10. Calcula quanto já foi pago
  -- =========================================================

  SELECT
    COALESCE(SUM(pp.amount), 0)
  INTO
    v_paid_before
  FROM contacts.partner_payments pp
  WHERE pp.agreement_id = v_agreement_id
    AND pp.status = 'completed';

  v_agreement_total :=
    ROUND(
      COALESCE(v_agreement_total, 0),
      2
    );

  v_paid_before :=
    ROUND(
      COALESCE(v_paid_before, 0),
      2
    );

  v_balance_before :=
    ROUND(
      v_agreement_total - v_paid_before,
      2
    );

  IF v_balance_before <= 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'agreement_without_balance',
      'agreement_id', v_agreement_id,
      'agreement_total', v_agreement_total,
      'already_paid', v_paid_before,
      'remaining_balance', v_balance_before
    );
  END IF;


  -- =========================================================
  -- 11. Busca movement_type de parceiro
  --
  -- Não usamos ID fixo.
  -- No seu banco atualmente ele é 6.
  -- =========================================================

  SELECT mt.id
  INTO v_movement_type_id
  FROM inventory.movement_types mt
  WHERE mt.code = 'partner_payment'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_payment_movement_type_not_found'
    );
  END IF;


  -- =========================================================
  -- 12. Agrupa produtos repetidos e valida tudo
  -- =========================================================

  FOR v_product_id, v_quantity IN

    SELECT
      (x.value ->> 'product_id')::bigint AS product_id,
      SUM(
        (x.value ->> 'quantity')::numeric
      ) AS quantity
    FROM jsonb_array_elements(v_normalized_items) x(value)
    GROUP BY
      (x.value ->> 'product_id')::bigint
    ORDER BY
      (x.value ->> 'product_id')::bigint

  LOOP

    -- ---------------------------------------------------------
    -- Busca produto e custo atual
    -- ---------------------------------------------------------

    SELECT
      p.name,
      p.brand_id,
      b.name,
      COALESCE(p.cost_price, 0),
      COALESCE(p.is_active, true),
      COALESCE(p.is_deleted, false),
      COALESCE(p.is_service, false)
    INTO
      v_product_name,
      v_brand_id,
      v_brand_name,
      v_cost_price,
      v_product_active,
      v_product_deleted,
      v_product_service
    FROM catalog.products p
    LEFT JOIN catalog.brands b
      ON b.id = p.brand_id
    WHERE p.id = v_product_id
    FOR SHARE OF p;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'product_not_found',
        'product_id', v_product_id
      );
    END IF;


    -- ---------------------------------------------------------
    -- Produto precisa estar disponível
    -- ---------------------------------------------------------

    IF v_product_active = false
       OR v_product_deleted = true
       OR v_product_service = true
    THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'product_not_available',
        'product_id', v_product_id,
        'product_name', v_product_name
      );

    END IF;


    -- ---------------------------------------------------------
    -- Custo é obrigatório
    -- ---------------------------------------------------------

    IF v_cost_price <= 0 THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'product_without_cost_price',
        'product_id', v_product_id,
        'product_name', v_product_name
      );
    END IF;


    -- ---------------------------------------------------------
    -- Trava estoque
    -- ---------------------------------------------------------

    SELECT
      sb.quantity
    INTO
      v_stock_quantity
    FROM inventory.stock_balances sb
    WHERE sb.product_id = v_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'stock_balance_not_found',
        'product_id', v_product_id,
        'product_name', v_product_name
      );
    END IF;


    -- ---------------------------------------------------------
    -- Verifica estoque disponível
    -- ---------------------------------------------------------

    IF COALESCE(v_stock_quantity, 0) < v_quantity THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'insufficient_stock',
        'product_id', v_product_id,
        'product_name', v_product_name,
        'requested_quantity', v_quantity,
        'available_quantity', v_stock_quantity
      );

    END IF;


    -- ---------------------------------------------------------
    -- Calcula custo da linha
    -- ---------------------------------------------------------

    v_line_total :=
      ROUND(
        v_quantity * v_cost_price,
        2
      );

    v_payment_amount :=
      ROUND(
        v_payment_amount + v_line_total,
        2
      );


    -- ---------------------------------------------------------
    -- Guarda snapshot do item para criar depois
    -- ---------------------------------------------------------

    v_resolved_items :=
      v_resolved_items ||
      jsonb_build_array(
        jsonb_build_object(
          'product_id', v_product_id,
          'product_name', v_product_name,
          'brand_id', v_brand_id,
          'brand_name', v_brand_name,
          'quantity', v_quantity,
          'unit_cost', v_cost_price,
          'total_cost', v_line_total,
          'stock_before', v_stock_quantity,
          'stock_after', v_stock_quantity - v_quantity
        )
      );

  END LOOP;


  -- =========================================================
  -- 13. Valida saldo do acordo
  -- =========================================================

  IF v_payment_amount > v_balance_before THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'payment_exceeds_agreement_balance',
      'agreement_id', v_agreement_id,
      'agreement_total', v_agreement_total,
      'already_paid', v_paid_before,
      'remaining_balance', v_balance_before,
      'payment_amount', v_payment_amount,
      'excess_amount',
        ROUND(
          v_payment_amount - v_balance_before,
          2
        ),
      'items', v_resolved_items
    );

  END IF;


  -- =========================================================
  -- 14. Cria pagamento
  -- =========================================================

  INSERT INTO contacts.partner_payments (
    partner_id,
    agreement_id,
    payment_type,
    amount,
    status,
    notes
  )
  VALUES (
    v_partner_id,
    v_agreement_id,
    'product',
    v_payment_amount,
    'completed',
    NULLIF(
      BTRIM(COALESCE(p_notes, '')),
      ''
    )
  )
  RETURNING id
  INTO v_payment_id;


  -- =========================================================
  -- 15. Cria itens + movimentação + baixa estoque
  -- =========================================================

  FOR v_resolved_item IN

    SELECT value
    FROM jsonb_array_elements(v_resolved_items)

  LOOP

    v_product_id :=
      (v_resolved_item ->> 'product_id')::bigint;

    v_quantity :=
      (v_resolved_item ->> 'quantity')::numeric;

    v_cost_price :=
      (v_resolved_item ->> 'unit_cost')::numeric;


    -- ---------------------------------------------------------
    -- Item do pagamento
    -- ---------------------------------------------------------

    INSERT INTO contacts.partner_payment_items (
      partner_payment_id,
      product_id,
      quantity,
      unit_cost
    )
    VALUES (
      v_payment_id,
      v_product_id,
      v_quantity,
      v_cost_price
    );


    -- ---------------------------------------------------------
    -- HISTÓRICO DO ESTOQUE
    --
    -- IMPORTANTE:
    --
    -- quantity negativa = saída
    --
    -- movement_type = partner_payment
    --
    -- reference_type = partner_product_payment
    --
    -- O FRONT USARÁ ISSO PARA MOSTRAR:
    -- "Entrega a parceiro"
    -- ---------------------------------------------------------

    INSERT INTO inventory.stock_movements (
      product_id,
      quantity,
      unit_cost,
      reference_type,
      reference_id,
      movement_type_id,
      user_id,
      notes,
      moved_at
    )
    VALUES (
      v_product_id,

      -v_quantity,

      v_cost_price,

      'partner_product_payment',

      v_payment_id,

      v_movement_type_id,

      v_user_id,

      'Entrega em permuta para parceiro: ' || v_partner_name,

      now()
    );


    -- ---------------------------------------------------------
    -- BAIXA REAL DO ESTOQUE
    --
    -- stock_movements é histórico.
    -- stock_balances é o saldo real.
    --
    -- NÃO existe dupla baixa.
    -- ---------------------------------------------------------

    UPDATE inventory.stock_balances
    SET
      quantity = quantity - v_quantity,
      updated_at = now()
    WHERE product_id = v_product_id;


    -- ---------------------------------------------------------
    -- Segurança adicional
    -- ---------------------------------------------------------

    IF NOT FOUND THEN
      RAISE EXCEPTION
        USING
          ERRCODE = 'P0001',
          MESSAGE = 'stock_balance_update_failed';
    END IF;

  END LOOP;


  -- =========================================================
  -- 16. Calcula saldo final
  -- =========================================================

  v_balance_after :=
    ROUND(
      v_balance_before - v_payment_amount,
      2
    );


  -- =========================================================
  -- 17. Finaliza acordo se saldo zerou
  -- =========================================================

  IF v_balance_after = 0 THEN

    UPDATE contacts.partner_agreements
    SET
      status = 'completed',
      updated_at = now()
    WHERE id = v_agreement_id;

  ELSE

    UPDATE contacts.partner_agreements
    SET
      updated_at = now()
    WHERE id = v_agreement_id;

  END IF;


  -- =========================================================
  -- 18. Retorno de sucesso
  -- =========================================================

  RETURN jsonb_build_object(

    'success', true,

    'reason',
      'partner_product_payment_created',

    'payment_id',
      v_payment_id,

    'payment_type',
      'product',

    'partner',
      jsonb_build_object(
        'id', v_partner_id,
        'name', v_partner_name,
        'profile_type', v_profile_type::text
      ),

    'agreement',
      jsonb_build_object(
        'id', v_agreement_id,
        'total_amount', v_agreement_total,
        'paid_before', v_paid_before,
        'balance_before', v_balance_before,
        'payment_amount', v_payment_amount,
        'balance_after', v_balance_after,
        'status',
          CASE
            WHEN v_balance_after = 0
              THEN 'completed'
            ELSE 'active'
          END
      ),

    'items',
      v_resolved_items,

    'items_count',
      jsonb_array_length(v_resolved_items),

    'stock_movement_type',
      'partner_payment',

    'stock_reference_type',
      'partner_product_payment',

    'stock_updated',
      true
  );


EXCEPTION

  WHEN OTHERS THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'unexpected_error'
    );

END;
$$;


--
-- Name: create_partner_with_products_1(text, text, jsonb, numeric, date, date, jsonb, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_partner_with_products_1(p_name text, p_profile_type text, p_product_brands jsonb, p_barter_total_cost numeric, p_product_received_date date, p_sponsorship_expiration_date date, p_items jsonb, p_user_id text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'catalog', 'inventory', 'sessions_hub', 'public'
    AS $$
DECLARE

  -- =========================================================
  -- PARCEIRO
  -- =========================================================

  v_name text;

  v_profile_type contacts.athlete_profile_type;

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

  IF p_barter_total_cost IS NULL
     OR p_barter_total_cost <= 0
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

  IF p_product_received_date IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'product_received_date_required',
      'message', 'A data de retirada dos produtos é obrigatória.'
    );

  END IF;


  -- =========================================================
  -- 5. VALIDA DATA DE VENCIMENTO
  -- =========================================================

  IF p_sponsorship_expiration_date IS NULL THEN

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
$$;


--
-- Name: sellers; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.sellers (
    name text NOT NULL,
    email text,
    phone text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id bigint NOT NULL,
    user_id uuid
);


--
-- Name: create_seller(text, text, text, boolean); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_seller(p_name text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_is_active boolean DEFAULT true) RETURNS contacts.sellers
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_seller contacts.sellers;
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'name é obrigatório';
  END IF;

  INSERT INTO contacts.sellers (
    name,
    email,
    phone,
    is_active,
    created_at,
    updated_at
  )
  VALUES (
    p_name,
    p_email,
    p_phone,
    COALESCE(p_is_active, true),
    now(),
    now()
  )
  RETURNING * INTO v_seller;

  RETURN v_seller;
END;
$$;


--
-- Name: create_supplier(text, bigint, text, text, text, text, text, text, text, text, text, text, text, text, text, text, boolean); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.create_supplier(p_company_name text, p_contact_type_id bigint DEFAULT NULL::bigint, p_trade_name text DEFAULT NULL::text, p_document text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_contact_name text DEFAULT NULL::text, p_contact_source text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_street text DEFAULT NULL::text, p_number text DEFAULT NULL::text, p_neighborhood text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_zip_code text DEFAULT NULL::text, p_complement text DEFAULT NULL::text, p_is_active boolean DEFAULT true) RETURNS contacts.suppliers
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_supplier contacts.suppliers;
BEGIN
  IF p_company_name IS NULL OR btrim(p_company_name) = '' THEN
    RAISE EXCEPTION 'company_name é obrigatório';
  END IF;

  IF p_contact_type_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM contacts.contact_types ct
    WHERE ct.id = p_contact_type_id
  ) THEN
    RAISE EXCEPTION 'contact_type_id % não encontrado em contacts.contact_types', p_contact_type_id;
  END IF;

  INSERT INTO contacts.suppliers (
    contact_type_id,
    company_name,
    trade_name,
    document,
    email,
    phone,
    contact_name,
    contact_source,
    notes,
    street,
    number,
    neighborhood,
    city,
    state,
    zip_code,
    complement,
    is_active,
    created_at,
    updated_at
  )
  VALUES (
    p_contact_type_id,
    p_company_name,
    p_trade_name,
    p_document,
    p_email,
    p_phone,
    p_contact_name,
    p_contact_source,
    p_notes,
    p_street,
    p_number,
    p_neighborhood,
    p_city,
    p_state,
    p_zip_code,
    p_complement,
    COALESCE(p_is_active, true),
    now(),
    now()
  )
  RETURNING * INTO v_supplier;

  RETURN v_supplier;
END;
$$;


--
-- Name: deactivate_client(bigint); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.deactivate_client(p_client_id bigint) RETURNS TABLE(success boolean, message text)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_exists boolean;
begin
  -- verifica se existe
  select exists (
    select 1
    from contacts.clients
    where id = p_client_id
  ) into v_exists;

  if not v_exists then
    return query
    select
      false,
      'client not found';
    return;
  end if;

  -- atualiza para inativo
  update contacts.clients
  set
    is_active = false,
    updated_at = now()
  where id = p_client_id;

  return query
  select
    true,
    'client deactivated successfully';
end;
$$;


--
-- Name: deactivate_supplier(bigint); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.deactivate_supplier(p_supplier_id bigint) RETURNS TABLE(success boolean, message text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_exists boolean;
begin
  select exists (
    select 1
    from contacts.suppliers
    where id = p_supplier_id
  ) into v_exists;

  if not v_exists then
    return query
    select false, 'supplier not found';
    return;
  end if;

  update contacts.suppliers
  set
    is_active = false,
    updated_at = now()
  where id = p_supplier_id;

  return query
  select true, 'supplier deactivated successfully';
end;
$$;


--
-- Name: delete_athlete(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.delete_athlete(p_athlete_id text) RETURNS contacts.athletes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_athlete contacts.athletes;
BEGIN
  UPDATE contacts.athletes
  SET
    is_active = false,
    updated_at = now()
  WHERE id = p_athlete_id::bigint
    AND is_active = true
  RETURNING *
  INTO v_athlete;

  IF v_athlete.id IS NULL THEN
    RAISE EXCEPTION 'Atleta não encontrado ou já está inativo';
  END IF;

  RETURN v_athlete;
END;
$$;


--
-- Name: delete_athlete_lead(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.delete_athlete_lead(p_lead_id text) RETURNS contacts.athlete_leads
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_lead contacts.athlete_leads;
BEGIN

  UPDATE contacts.athlete_leads
  SET
    is_active = false,
    ended_at = COALESCE(ended_at, now()),
    updated_at = now()
  WHERE id = p_lead_id::bigint
    AND is_active = true
  RETURNING *
  INTO v_lead;

  IF v_lead.id IS NULL THEN
    RAISE EXCEPTION 'Lead não encontrado ou já está inativo';
  END IF;

  RETURN v_lead;

EXCEPTION
  WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'ID do lead inválido';
END;
$$;


--
-- Name: get_active_athlete_leads(); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_active_athlete_leads() RETURNS TABLE(id bigint, athlete_id bigint, athlete_name text, phone text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  SELECT
    al.id,
    al.athlete_id,
    a.name AS athlete_name,
    al.phone,
    al.is_active,
    al.created_at,
    al.updated_at
  FROM contacts.athlete_leads al
  INNER JOIN contacts.athletes a
    ON a.id = al.athlete_id
  WHERE al.is_active = true
  ORDER BY al.created_at DESC;
$$;


--
-- Name: get_active_athletes(); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_active_athletes() RETURNS SETOF contacts.athletes
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  SELECT *
  FROM contacts.athletes
  WHERE is_active = true
  ORDER BY name ASC;
$$;


--
-- Name: get_athlete_acquisition_sales(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_athlete_acquisition_sales(p_athlete_id text DEFAULT NULL::text) RETURNS TABLE(attribution_id bigint, athlete_id bigint, athlete_name text, athlete_product_brands text[], athlete_lead_id bigint, sale_order_id bigint, client_id bigint, client_name text, client_phone text, attributed_phone text, sold_at timestamp with time zone, sale_date date, sale_amount numeric, products_count bigint, total_items numeric, products jsonb)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'orders', 'catalog', 'public'
    AS $$
DECLARE
  v_athlete_id bigint;
BEGIN
  ------------------------------------------------------------
  -- Filtro opcional por atleta
  ------------------------------------------------------------

  IF p_athlete_id IS NOT NULL
     AND trim(p_athlete_id) <> ''
  THEN
    BEGIN
      v_athlete_id := p_athlete_id::bigint;
    EXCEPTION
      WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'ID do atleta inválido';
    END;
  ELSE
    v_athlete_id := NULL;
  END IF;


  ------------------------------------------------------------
  -- Retorna somente vendas que realmente foram atribuídas
  -- como aquisição pelo backend.
  ------------------------------------------------------------

  RETURN QUERY

  SELECT
    asa.id AS attribution_id,

    asa.athlete_id,
    a.name AS athlete_name,
    a.product_brands AS athlete_product_brands,

    asa.athlete_lead_id,

    asa.sale_order_id,

    asa.client_id,
    c.full_name AS client_name,

    COALESCE(
      NULLIF(c.phone, ''),
      asa.phone
    ) AS client_phone,

    asa.phone AS attributed_phone,

    asa.sold_at,
    asa.sold_at::date AS sale_date,
    asa.sale_amount,

    COALESCE(
      item_data.products_count,
      0
    )::bigint AS products_count,

    COALESCE(
      item_data.total_items,
      0
    )::numeric AS total_items,

    COALESCE(
      item_data.products,
      '[]'::jsonb
    ) AS products

  FROM contacts.athlete_sale_attributions asa

  INNER JOIN contacts.athletes a
    ON a.id = asa.athlete_id

  LEFT JOIN contacts.clients c
    ON c.id = asa.client_id


  ------------------------------------------------------------
  -- Produtos pertencentes ao pedido atribuído
  ------------------------------------------------------------

  LEFT JOIN LATERAL (
    SELECT
      COUNT(*)::bigint AS products_count,

      COALESCE(
        SUM(soi.quantity),
        0
      )::numeric AS total_items,

      COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'sale_order_item_id', soi.id,
            'product_id', p.id,
            'product_name', p.name,
            'brand_id', b.id,
            'brand_name', b.name,
            'quantity', soi.quantity,
            'unit_price', soi.unit_price,
            'line_total', soi.total_amount
          )
          ORDER BY soi.id
        ),
        '[]'::jsonb
      ) AS products

    FROM orders.sale_order_items soi

    LEFT JOIN catalog.products p
      ON p.id = soi.product_id

    LEFT JOIN catalog.brands b
      ON b.id = p.brand_id

    WHERE soi.sale_order_id = asa.sale_order_id
  ) item_data
    ON true


  WHERE
    v_athlete_id IS NULL
    OR asa.athlete_id = v_athlete_id

  ORDER BY
    asa.sold_at DESC,
    asa.id DESC;

END;
$$;


--
-- Name: get_athletes_performance(); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_athletes_performance() RETURNS TABLE(athlete_id bigint, athlete_name text, profile_type contacts.athlete_profile_type, product_brands text[], leads_count bigint, acquisition_sales_count bigint, conversion_rate numeric, acquisition_sales_amount numeric)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  WITH leads AS (
    SELECT
      al.athlete_id,

      COUNT(
        DISTINCT regexp_replace(
          COALESCE(al.phone, ''),
          '[^0-9]',
          '',
          'g'
        )
      ) AS leads_count

    FROM contacts.athlete_leads al

    GROUP BY al.athlete_id
  ),

  acquisitions AS (
    SELECT
      asa.athlete_id,

      COUNT(*)::bigint AS acquisition_sales_count,

      COALESCE(
        SUM(asa.sale_amount),
        0
      ) AS acquisition_sales_amount

    FROM contacts.athlete_sale_attributions asa

    GROUP BY asa.athlete_id
  )

  SELECT
    a.id AS athlete_id,

    a.name AS athlete_name,

    a.profile_type,

    a.product_brands,

    COALESCE(
      l.leads_count,
      0
    ) AS leads_count,

    COALESCE(
      ac.acquisition_sales_count,
      0
    ) AS acquisition_sales_count,

    CASE
      WHEN COALESCE(l.leads_count, 0) = 0
      THEN 0::numeric

      ELSE ROUND(
        (
          COALESCE(
            ac.acquisition_sales_count,
            0
          )::numeric
          /
          l.leads_count::numeric
        ) * 100,
        2
      )
    END AS conversion_rate,

    COALESCE(
      ac.acquisition_sales_amount,
      0
    ) AS acquisition_sales_amount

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


--
-- Name: get_client_address_by_phone(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_client_address_by_phone(p_phone text) RETURNS TABLE(client_id bigint, full_name text, cpf text, email text, phone text, main_address jsonb, delivery_address jsonb)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  with input_phone as (
    select
      regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as phone_digits
  ),
  normalized_input as (
    select
      phone_digits,
      case
        when length(phone_digits) >= 12 and left(phone_digits, 2) = '55'
          then substring(phone_digits from 3)
        else phone_digits
      end as phone_without_country
    from input_phone
  ),
  normalized_clients as (
    select
      c.*,
      regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') as client_phone_digits,
      case
        when length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 12
          and left(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 2) = '55'
          then substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 3)
        else regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')
      end as client_phone_without_country
    from contacts.clients c
    where c.is_active = true
  )
  select
    c.id as client_id,
    c.full_name,
    c.cpf,
    c.email,
    c.phone,

    jsonb_build_object(
      'street', c.main_street,
      'number', c.main_number,
      'neighborhood', c.main_neighborhood,
      'city', c.main_city,
      'state', c.main_state,
      'zip_code', c.main_zip_code,
      'complement', c.main_complement
    ) as main_address,

    jsonb_build_object(
      'street', c.delivery_street,
      'number', c.delivery_number,
      'neighborhood', c.delivery_neighborhood,
      'city', c.delivery_city,
      'state', c.delivery_state,
      'zip_code', c.delivery_zip_code,
      'complement', c.delivery_complement
    ) as delivery_address

  from normalized_clients c
  cross join normalized_input i
  where
    c.client_phone_digits = i.phone_digits
    or c.client_phone_without_country = i.phone_without_country
  order by c.id desc
  limit 1;
$$;


--
-- Name: get_client_sale_orders(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_client_sale_orders(p_client_phone text) RETURNS TABLE(sale_order_id bigint, client_id bigint, client_name text, client_phone text, sold_at timestamp with time zone, created_at timestamp with time zone, amount numeric, is_paid boolean, already_linked boolean, products_count bigint, products jsonb, order_status text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'orders', 'catalog', 'public'
    AS $$
WITH normalized_input AS (
  SELECT
    regexp_replace(
      COALESCE(p_client_phone, ''),
      '[^0-9]',
      '',
      'g'
    ) AS phone
),

matched_clients AS (
  SELECT
    c.id,
    c.full_name,
    c.phone
  FROM contacts.clients c
  CROSS JOIN normalized_input ni
  WHERE ni.phone <> ''
    AND regexp_replace(
          COALESCE(c.phone, ''),
          '[^0-9]',
          '',
          'g'
        ) = ni.phone
),

paid_sales AS (
  SELECT
    vps.sale_order_id,
    MAX(vps.sold_at) AS sold_at
  FROM orders.v_paid_sales vps
  GROUP BY vps.sale_order_id
)

SELECT
  so.id AS sale_order_id,

  so.client_id,

  mc.full_name AS client_name,

  regexp_replace(
    COALESCE(mc.phone, ''),
    '[^0-9]',
    '',
    'g'
  ) AS client_phone,

  ps.sold_at,

  so.created_at,

  COALESCE(so.total_amount, 0) AS amount,

  (ps.sale_order_id IS NOT NULL) AS is_paid,

  EXISTS (
    SELECT 1
    FROM contacts.athlete_sale_attributions asa
    WHERE asa.sale_order_id = so.id
  ) AS already_linked,

  COALESCE(item_data.products_count, 0)::bigint
    AS products_count,

  COALESCE(
    item_data.products,
    '[]'::jsonb
  ) AS products,

  so.status AS order_status

FROM orders.sale_orders so

INNER JOIN matched_clients mc
  ON mc.id = so.client_id

LEFT JOIN paid_sales ps
  ON ps.sale_order_id = so.id


-- ============================================================
-- Produtos do pedido
-- ============================================================

LEFT JOIN LATERAL (
  SELECT

    COUNT(*)::bigint AS products_count,

    COALESCE(
      jsonb_agg(
        jsonb_build_object(

          'sale_order_item_id',
            soi.id,

          'product_id',
            p.id,

          'product_name',
            p.name,

          'brand_id',
            b.id,

          'brand_name',
            b.name,

          'quantity',
            soi.quantity,

          'unit_price',
            soi.unit_price,

          'line_total',
            soi.total_amount

        )
        ORDER BY soi.id
      ),
      '[]'::jsonb
    ) AS products

  FROM orders.sale_order_items soi

  LEFT JOIN catalog.products p
    ON p.id = soi.product_id

  LEFT JOIN catalog.brands b
    ON b.id = p.brand_id

  WHERE soi.sale_order_id = so.id

) item_data
  ON true


ORDER BY
  COALESCE(ps.sold_at, so.created_at) DESC,
  so.id DESC;
$$;


--
-- Name: get_clients(integer, integer, bigint, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_clients(p_page integer DEFAULT 1, p_limit integer DEFAULT 20, p_client_id bigint DEFAULT NULL::bigint, p_status text DEFAULT 'active'::text) RETURNS TABLE(id bigint, contact_type_id bigint, contact_type_name text, seller_id bigint, seller_name text, full_name text, cpf text, birth_date date, email text, phone text, contact_source text, notes text, main_street text, main_number text, main_neighborhood text, main_city text, main_state text, main_zip_code text, main_complement text, delivery_street text, delivery_number text, delivery_neighborhood text, delivery_city text, delivery_state text, delivery_zip_code text, delivery_complement text, is_active boolean, created_at timestamp with time zone, updated_at timestamp with time zone, total_count bigint, current_page integer, per_page integer, total_pages integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
declare
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer;
  v_total_count bigint;
  v_total_pages integer;
  v_status text := lower(coalesce(p_status, 'active'));
begin
  if v_status not in ('active', 'inactive', 'all') then
    raise exception 'invalid p_status: %. Allowed values: active, inactive, all', p_status;
  end if;

  v_offset := (v_page - 1) * v_limit;

  select count(*)
    into v_total_count
  from contacts.clients c
  where (p_client_id is null or c.id = p_client_id)
    and (
      v_status = 'all'
      or (v_status = 'active' and c.is_active = true)
      or (v_status = 'inactive' and c.is_active = false)
    );

  v_total_pages := case
    when v_total_count = 0 then 0
    else ceil(v_total_count::numeric / v_limit)::integer
  end;

  return query
  select
    c.id,
    c.contact_type_id,
    ct.name as contact_type_name,
    c.seller_id,
    s.name as seller_name,
    c.full_name,
    c.cpf,
    c.birth_date,
    c.email,
    c.phone,
    c.contact_source,
    c.notes,
    c.main_street,
    c.main_number,
    c.main_neighborhood,
    c.main_city,
    c.main_state,
    c.main_zip_code,
    c.main_complement,
    c.delivery_street,
    c.delivery_number,
    c.delivery_neighborhood,
    c.delivery_city,
    c.delivery_state,
    c.delivery_zip_code,
    c.delivery_complement,
    c.is_active,
    c.created_at,
    c.updated_at,
    v_total_count as total_count,
    case when p_client_id is not null then 1 else v_page end as current_page,
    case when p_client_id is not null then 1 else v_limit end as per_page,
    v_total_pages as total_pages
  from contacts.clients c
  left join contacts.contact_types ct
    on ct.id = c.contact_type_id
  left join contacts.sellers s
    on s.id = c.seller_id
  where (p_client_id is null or c.id = p_client_id)
    and (
      v_status = 'all'
      or (v_status = 'active' and c.is_active = true)
      or (v_status = 'inactive' and c.is_active = false)
    )
  order by c.created_at desc, c.id desc
  limit case when p_client_id is not null then 1 else v_limit end
  offset case when p_client_id is not null then 0 else v_offset end;
end;
$$;


--
-- Name: get_contact_types(bigint, text, text, boolean, integer, integer); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_contact_types(p_id bigint DEFAULT NULL::bigint, p_name text DEFAULT NULL::text, p_description text DEFAULT NULL::text, p_is_active boolean DEFAULT NULL::boolean, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF contacts.contact_types
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  SELECT ct.*
  FROM contacts.contact_types ct
  WHERE (p_id IS NULL OR ct.id = p_id)
    AND (p_name IS NULL OR ct.name ILIKE '%' || p_name || '%')
    AND (p_description IS NULL OR ct.description ILIKE '%' || p_description || '%')
    AND (p_is_active IS NULL OR ct.is_active = p_is_active)
  ORDER BY ct.name ASC, ct.id ASC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_partner_financial_summary(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_partner_financial_summary(p_partner_id text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_partner_id bigint;

  v_partner_name text;
  v_profile_type contacts.athlete_profile_type;

  v_agreements jsonb;
BEGIN

  ------------------------------------------------------------
  -- 1. Partner ID
  ------------------------------------------------------------

  BEGIN
    v_partner_id :=
      NULLIF(
        BTRIM(COALESCE(p_partner_id, '')),
        ''
      )::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_partner_id'
      );
  END;


  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_id_required'
    );
  END IF;


  ------------------------------------------------------------
  -- 2. Parceiro
  ------------------------------------------------------------

  SELECT
    a.name,
    a.profile_type
  INTO
    v_partner_name,
    v_profile_type
  FROM contacts.athletes a
  WHERE a.id = v_partner_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_not_found',
      'partner_id', v_partner_id
    );
  END IF;


  ------------------------------------------------------------
  -- 3. Acordos + totais
  ------------------------------------------------------------

  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(

          'agreement_id',
            x.agreement_id,

          'total_amount',
            x.total_amount,

          'total_paid',
            x.total_paid,

          'paid_in_products',
            x.paid_in_products,

          'paid_in_cash',
            x.paid_in_cash,

          'remaining_balance',
            x.remaining_balance,

          'payments_count',
            x.payments_count,

          'status',
            x.status,

          'starts_at',
            x.starts_at,

          'ends_at',
            x.ends_at,

          'notes',
            x.notes,

          'created_at',
            x.created_at
        )
        ORDER BY
          x.created_at DESC
      ),
      '[]'::jsonb
    )

  INTO v_agreements

  FROM (
    SELECT

      pa.id AS agreement_id,

      pa.total_amount,

      COALESCE(
        SUM(pp.amount)
          FILTER (
            WHERE pp.status = 'completed'
          ),
        0
      ) AS total_paid,

      COALESCE(
        SUM(pp.amount)
          FILTER (
            WHERE pp.status = 'completed'
              AND pp.payment_type = 'product'
          ),
        0
      ) AS paid_in_products,

      COALESCE(
        SUM(pp.amount)
          FILTER (
            WHERE pp.status = 'completed'
              AND pp.payment_type = 'cash'
          ),
        0
      ) AS paid_in_cash,

      GREATEST(
        pa.total_amount
        -
        COALESCE(
          SUM(pp.amount)
            FILTER (
              WHERE pp.status = 'completed'
            ),
          0
        ),
        0
      ) AS remaining_balance,

      COUNT(pp.id)
        FILTER (
          WHERE pp.status = 'completed'
        )::bigint AS payments_count,

      pa.status,

      pa.starts_at,

      pa.ends_at,

      pa.notes,

      pa.created_at

    FROM contacts.partner_agreements pa

    LEFT JOIN contacts.partner_payments pp
      ON pp.agreement_id = pa.id

    WHERE pa.partner_id = v_partner_id

    GROUP BY
      pa.id,
      pa.total_amount,
      pa.status,
      pa.starts_at,
      pa.ends_at,
      pa.notes,
      pa.created_at

  ) x;


  ------------------------------------------------------------
  -- 4. Retorno
  ------------------------------------------------------------

  RETURN jsonb_build_object(
    'success', true,

    'partner',
      jsonb_build_object(
        'id',
          v_partner_id,

        'name',
          v_partner_name,

        'profile_type',
          v_profile_type::text
      ),

    'agreements',
      v_agreements
  );

END;
$$;


--
-- Name: get_partner_payment_accounts(); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_partner_payment_accounts() RETURNS TABLE(account_id bigint, account_name text, account_type text, opening_balance numeric, total_in numeric, total_out numeric, current_balance numeric, is_active boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'finance', 'public'
    AS $$
SELECT
  a.id AS account_id,

  a.name AS account_name,

  a.account_type,

  a.opening_balance,

  COALESCE(
    SUM(t.amount)
      FILTER (
        WHERE t.transaction_type = 'in'
      ),
    0
  ) AS total_in,

  COALESCE(
    SUM(t.amount)
      FILTER (
        WHERE t.transaction_type = 'out'
      ),
    0
  ) AS total_out,

  (
    a.opening_balance
    +
    COALESCE(
      SUM(t.amount)
        FILTER (
          WHERE t.transaction_type = 'in'
        ),
      0
    )
    -
    COALESCE(
      SUM(t.amount)
        FILTER (
          WHERE t.transaction_type = 'out'
        ),
      0
    )
  ) AS current_balance,

  a.is_active

FROM finance.accounts a

LEFT JOIN finance.transactions t
  ON t.account_id = a.id

WHERE a.is_active = true

GROUP BY
  a.id,
  a.name,
  a.account_type,
  a.opening_balance,
  a.is_active

ORDER BY a.name;
$$;


--
-- Name: get_partner_payment_history(text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_partner_payment_history(p_partner_id text, p_agreement_id text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'catalog', 'finance', 'public'
    AS $$
DECLARE
  v_partner_id bigint;
  v_agreement_id bigint;

  v_partner_name text;
  v_profile_type contacts.athlete_profile_type;

  v_payments jsonb;
  v_total_records bigint := 0;
BEGIN

  ------------------------------------------------------------
  -- 1. partner_id
  ------------------------------------------------------------

  BEGIN
    v_partner_id :=
      NULLIF(
        BTRIM(COALESCE(p_partner_id, '')),
        ''
      )::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_partner_id'
      );
  END;

  IF v_partner_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_id_required'
    );
  END IF;


  ------------------------------------------------------------
  -- 2. agreement_id opcional
  ------------------------------------------------------------

  IF NULLIF(
       BTRIM(COALESCE(p_agreement_id, '')),
       ''
     ) IS NOT NULL
  THEN

    BEGIN
      v_agreement_id :=
        BTRIM(p_agreement_id)::bigint;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN jsonb_build_object(
          'success', false,
          'reason', 'invalid_agreement_id'
        );
    END;

  END IF;


  ------------------------------------------------------------
  -- 3. Parceiro
  ------------------------------------------------------------

  SELECT
    a.name,
    a.profile_type
  INTO
    v_partner_name,
    v_profile_type
  FROM contacts.athletes a
  WHERE a.id = v_partner_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'partner_not_found',
      'partner_id', v_partner_id
    );
  END IF;


  ------------------------------------------------------------
  -- 4. Valida acordo se informado
  ------------------------------------------------------------

  IF v_agreement_id IS NOT NULL THEN

    IF NOT EXISTS (
      SELECT 1
      FROM contacts.partner_agreements pa
      WHERE pa.id = v_agreement_id
        AND pa.partner_id = v_partner_id
    ) THEN

      RETURN jsonb_build_object(
        'success', false,
        'reason', 'agreement_not_found_for_partner',
        'partner_id', v_partner_id,
        'agreement_id', v_agreement_id
      );

    END IF;

  END IF;


  ------------------------------------------------------------
  -- 5. Histórico
  ------------------------------------------------------------

  WITH history AS (
    SELECT
      pp.id AS payment_id,
      pp.agreement_id,
      pp.payment_type,
      pp.amount,
      pp.status,
      pp.notes,
      pp.created_at,
      pp.updated_at,

      pp.cash_account_id,
      pp.financial_transaction_id,

      fa.name AS account_name,
      fa.account_type,

      ft.transaction_type AS financial_transaction_type,
      ft.category AS financial_category,
      ft.description AS financial_description,
      ft.occurred_at AS financial_occurred_at,
      ft.user_id AS financial_user_id,

      COALESCE(
        product_data.items,
        '[]'::jsonb
      ) AS items,

      COALESCE(
        product_data.items_count,
        0
      ) AS items_count

    FROM contacts.partner_payments pp

    LEFT JOIN finance.accounts fa
      ON fa.id = pp.cash_account_id

    LEFT JOIN finance.transactions ft
      ON ft.id = pp.financial_transaction_id

    LEFT JOIN LATERAL (
      SELECT
        COUNT(*)::bigint AS items_count,

        COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'item_id',
                ppi.id,

              'product_id',
                ppi.product_id,

              'product_name',
                p.name,

              'short_name',
                p.short_name,

              'brand_id',
                p.brand_id,

              'brand_name',
                b.name,

              'quantity',
                ppi.quantity,

              'unit_cost',
                ppi.unit_cost,

              'total_cost',
                COALESCE(
                  ppi.total_cost,
                  ppi.quantity * ppi.unit_cost
                ),

              'image_url',
                p.image_url
            )
            ORDER BY ppi.id
          ),
          '[]'::jsonb
        ) AS items

      FROM contacts.partner_payment_items ppi

      JOIN catalog.products p
        ON p.id = ppi.product_id

      LEFT JOIN catalog.brands b
        ON b.id = p.brand_id

      WHERE ppi.partner_payment_id = pp.id

    ) product_data
      ON true

    WHERE pp.partner_id = v_partner_id

      AND (
        v_agreement_id IS NULL
        OR pp.agreement_id = v_agreement_id
      )
  ),

  aggregated AS (
    SELECT
      COUNT(*)::bigint AS total_records,

      COALESCE(
        jsonb_agg(
          jsonb_build_object(

            'payment_id',
              h.payment_id,

            'agreement_id',
              h.agreement_id,

            'payment_type',
              h.payment_type,

            'amount',
              h.amount,

            'status',
              h.status,

            'notes',
              h.notes,

            'created_at',
              h.created_at,

            'updated_at',
              h.updated_at,

            'products',
              CASE
                WHEN h.payment_type = 'product'
                THEN jsonb_build_object(
                  'items_count',
                    h.items_count,

                  'items',
                    h.items
                )
                ELSE NULL
              END,

            'cash',
              CASE
                WHEN h.payment_type = 'cash'
                THEN jsonb_build_object(
                  'account_id',
                    h.cash_account_id,

                  'account_name',
                    h.account_name,

                  'account_type',
                    h.account_type,

                  'financial_transaction_id',
                    h.financial_transaction_id,

                  'transaction_type',
                    h.financial_transaction_type,

                  'category',
                    h.financial_category,

                  'description',
                    h.financial_description,

                  'occurred_at',
                    h.financial_occurred_at,

                  'user_id',
                    h.financial_user_id
                )
                ELSE NULL
              END
          )
          ORDER BY
            h.created_at DESC,
            h.payment_id DESC
        ),
        '[]'::jsonb
      ) AS payments

    FROM history h
  )

  SELECT
    a.total_records,
    a.payments
  INTO
    v_total_records,
    v_payments
  FROM aggregated a;


  ------------------------------------------------------------
  -- 6. Retorno
  ------------------------------------------------------------

  RETURN jsonb_build_object(
    'success', true,

    'partner',
      jsonb_build_object(
        'id',
          v_partner_id,

        'name',
          v_partner_name,

        'profile_type',
          v_profile_type::text
      ),

    'agreement_id',
      v_agreement_id,

    'total_records',
      COALESCE(v_total_records, 0),

    'payments',
      COALESCE(v_payments, '[]'::jsonb)
  );

END;
$$;


--
-- Name: get_partner_payment_products(); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_partner_payment_products() RETURNS TABLE(product_id bigint, product_name text, short_name text, brand_id bigint, brand_name text, cost_price numeric, sale_price numeric, stock_quantity numeric, is_available boolean, image_url text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'catalog', 'inventory', 'public'
    AS $$
WITH stock AS (
  SELECT
    sb.product_id,
    SUM(COALESCE(sb.quantity, 0)) AS quantity
  FROM inventory.stock_balances sb
  GROUP BY sb.product_id
)

SELECT
  p.id AS product_id,

  p.name AS product_name,

  p.short_name,

  p.brand_id,

  b.name AS brand_name,

  COALESCE(p.cost_price, 0) AS cost_price,

  COALESCE(p.sale_price, 0) AS sale_price,

  COALESCE(s.quantity, 0) AS stock_quantity,

  (
    COALESCE(s.quantity, 0) > 0
    AND COALESCE(p.cost_price, 0) > 0
  ) AS is_available,

  p.image_url

FROM catalog.products p

LEFT JOIN catalog.brands b
  ON b.id = p.brand_id

LEFT JOIN stock s
  ON s.product_id = p.id

WHERE COALESCE(p.is_active, true) = true
  AND COALESCE(p.is_deleted, false) = false
  AND COALESCE(p.is_service, false) = false

ORDER BY
  b.name NULLS LAST,
  p.name;
$$;


--
-- Name: get_sale_partner_link_context(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_sale_partner_link_context(p_sale_order_id text) RETURNS jsonb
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

  v_previous_sale_order_id bigint;

  v_candidates jsonb;
BEGIN

  ------------------------------------------------------------
  -- 1. Valida ID
  ------------------------------------------------------------

  BEGIN
    v_sale_order_id := trim(p_sale_order_id)::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'reason', 'invalid_sale_order_id'
      );
  END;


  ------------------------------------------------------------
  -- 2. Verifica se a venda existe
  ------------------------------------------------------------

  SELECT
    so.client_id,
    c.full_name,

    regexp_replace(
      COALESCE(c.phone, ''),
      '[^0-9]',
      '',
      'g'
    )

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


  ------------------------------------------------------------
  -- 3. A venda já possui parceiro?
  ------------------------------------------------------------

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


  ------------------------------------------------------------
  -- 4. Busca os dados da venda paga
  ------------------------------------------------------------

  SELECT
    ps.total_amount,
    ps.sold_at

  INTO
    v_sale_amount,
    v_sold_at

  FROM orders.v_paid_sales ps

  WHERE ps.sale_order_id = v_sale_order_id;


  ------------------------------------------------------------
  -- 5. Se já estiver vinculada, retorna imediatamente
  ------------------------------------------------------------

  IF v_attribution_id IS NOT NULL THEN

    RETURN jsonb_build_object(
      'success', true,

      'sale_order_id', v_sale_order_id,

      'client', jsonb_build_object(
        'id', v_client_id,
        'name', v_client_name,
        'phone', v_phone
      ),

      'sale', jsonb_build_object(
        'amount', v_sale_amount,
        'sold_at', v_sold_at,
        'is_paid', v_sold_at IS NOT NULL
      ),

      'already_linked', true,
      'can_link', false,
      'reason', 'sale_already_linked',

      'attribution', jsonb_build_object(
        'id', v_attribution_id,
        'source', v_existing_source
      ),

      'partner', jsonb_build_object(
        'id', v_existing_partner_id,
        'name', v_existing_partner_name,
        'profile_type', v_existing_profile_type
      ),

      'eligible_partners', '[]'::jsonb
    );

  END IF;


  ------------------------------------------------------------
  -- 6. Venda precisa estar paga
  ------------------------------------------------------------

  IF v_sold_at IS NULL THEN

    RETURN jsonb_build_object(
      'success', true,

      'sale_order_id', v_sale_order_id,

      'client', jsonb_build_object(
        'id', v_client_id,
        'name', v_client_name,
        'phone', v_phone
      ),

      'sale', jsonb_build_object(
        'amount', NULL,
        'sold_at', NULL,
        'is_paid', false
      ),

      'already_linked', false,
      'can_link', false,
      'reason', 'sale_not_paid',

      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );

  END IF;


  ------------------------------------------------------------
  -- 7. Cliente precisa ter telefone
  ------------------------------------------------------------

  IF v_phone IS NULL OR v_phone = '' THEN

    RETURN jsonb_build_object(
      'success', true,

      'sale_order_id', v_sale_order_id,

      'client', jsonb_build_object(
        'id', v_client_id,
        'name', v_client_name,
        'phone', NULL
      ),

      'sale', jsonb_build_object(
        'amount', v_sale_amount,
        'sold_at', v_sold_at,
        'is_paid', true
      ),

      'already_linked', false,
      'can_link', false,
      'reason', 'client_without_phone',

      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );

  END IF;


  ------------------------------------------------------------
  -- 8. Cliente já possui aquisição anterior?
  ------------------------------------------------------------

  SELECT
    asa.sale_order_id

  INTO
    v_previous_sale_order_id

  FROM contacts.athlete_sale_attributions asa

  WHERE asa.phone = v_phone

  ORDER BY asa.sold_at ASC
  LIMIT 1;


  IF v_previous_sale_order_id IS NOT NULL THEN

    RETURN jsonb_build_object(
      'success', true,

      'sale_order_id', v_sale_order_id,

      'client', jsonb_build_object(
        'id', v_client_id,
        'name', v_client_name,
        'phone', v_phone
      ),

      'sale', jsonb_build_object(
        'amount', v_sale_amount,
        'sold_at', v_sold_at,
        'is_paid', true
      ),

      'already_linked', false,
      'can_link', false,
      'reason', 'client_already_acquired',

      'previous_acquisition_sale_order_id',
        v_previous_sale_order_id,

      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );

  END IF;


  ------------------------------------------------------------
  -- 9. Busca parceiros elegíveis
  --
  -- Para entrar na lista:
  --
  -- - telefone precisa pertencer ao parceiro;
  -- - vínculo precisa existir na data da venda;
  -- - parceiro precisa estar ativo;
  -- - venda precisa ser a primeira compra paga após o vínculo.
  ------------------------------------------------------------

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

    WHERE

      a.is_active = true

      AND regexp_replace(
            COALESCE(al.phone, ''),
            '[^0-9]',
            '',
            'g'
          ) = v_phone

      AND al.created_at <= v_sold_at

      AND (
        al.ended_at IS NULL
        OR al.ended_at > v_sold_at
      )

      --------------------------------------------------------
      -- A venda selecionada precisa ser a primeira paga
      -- depois da criação desse vínculo.
      --------------------------------------------------------

      AND (
        SELECT ps.sale_order_id

        FROM orders.v_paid_sales ps

        INNER JOIN contacts.clients pc
          ON pc.id = ps.client_id

        WHERE regexp_replace(
                COALESCE(pc.phone, ''),
                '[^0-9]',
                '',
                'g'
              ) = v_phone

          AND ps.sold_at >= al.created_at

          AND (
            al.ended_at IS NULL
            OR ps.sold_at < al.ended_at
          )

        ORDER BY
          ps.sold_at ASC,
          ps.sale_order_id ASC

        LIMIT 1

      ) = v_sale_order_id

    ORDER BY
      a.id,
      al.created_at DESC

  ) candidate;


  ------------------------------------------------------------
  -- 10. Nenhum parceiro elegível
  ------------------------------------------------------------

  IF jsonb_array_length(v_candidates) = 0 THEN

    RETURN jsonb_build_object(
      'success', true,

      'sale_order_id', v_sale_order_id,

      'client', jsonb_build_object(
        'id', v_client_id,
        'name', v_client_name,
        'phone', v_phone
      ),

      'sale', jsonb_build_object(
        'amount', v_sale_amount,
        'sold_at', v_sold_at,
        'is_paid', true
      ),

      'already_linked', false,
      'can_link', false,
      'reason', 'no_eligible_partner_for_sale',

      'partner', NULL,
      'eligible_partners', '[]'::jsonb
    );

  END IF;


  ------------------------------------------------------------
  -- 11. Pode vincular
  ------------------------------------------------------------

  RETURN jsonb_build_object(
    'success', true,

    'sale_order_id', v_sale_order_id,

    'client', jsonb_build_object(
      'id', v_client_id,
      'name', v_client_name,
      'phone', v_phone
    ),

    'sale', jsonb_build_object(
      'amount', v_sale_amount,
      'sold_at', v_sold_at,
      'is_paid', true
    ),

    'already_linked', false,
    'can_link', true,
    'reason', 'eligible_partner_found',

    'partner', NULL,

    'eligible_partners', v_candidates
  );

END;
$$;


--
-- Name: get_sellers(bigint, text, text, text, boolean, integer, integer); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_sellers(p_id bigint DEFAULT NULL::bigint, p_name text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_is_active boolean DEFAULT NULL::boolean, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF contacts.sellers
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  SELECT s.*
  FROM contacts.sellers s
  WHERE (p_id IS NULL OR s.id = p_id)
    AND (p_name IS NULL OR s.name ILIKE '%' || p_name || '%')
    AND (p_email IS NULL OR s.email ILIKE '%' || p_email || '%')
    AND (p_phone IS NULL OR s.phone = p_phone)
    AND (p_is_active IS NULL OR s.is_active = p_is_active)
  ORDER BY s.name ASC, s.id ASC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_suppliers(bigint, bigint, text, text, text, text, text, text, text, text, text, text, boolean, integer, integer); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.get_suppliers(p_id bigint DEFAULT NULL::bigint, p_contact_type_id bigint DEFAULT NULL::bigint, p_company_name text DEFAULT NULL::text, p_trade_name text DEFAULT NULL::text, p_document text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_contact_name text DEFAULT NULL::text, p_contact_source text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_city text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_is_active boolean DEFAULT NULL::boolean, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF contacts.suppliers
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
  SELECT s.*
  FROM contacts.suppliers s
  WHERE (p_id IS NULL OR s.id = p_id)
    AND (p_contact_type_id IS NULL OR s.contact_type_id = p_contact_type_id)
    AND (p_company_name IS NULL OR s.company_name ILIKE '%' || p_company_name || '%')
    AND (p_trade_name IS NULL OR s.trade_name ILIKE '%' || p_trade_name || '%')
    AND (p_document IS NULL OR s.document = p_document)
    AND (p_email IS NULL OR s.email ILIKE '%' || p_email || '%')
    AND (p_phone IS NULL OR s.phone = p_phone)
    AND (p_contact_name IS NULL OR s.contact_name ILIKE '%' || p_contact_name || '%')
    AND (p_contact_source IS NULL OR s.contact_source ILIKE '%' || p_contact_source || '%')
    AND (p_notes IS NULL OR s.notes ILIKE '%' || p_notes || '%')
    AND (p_city IS NULL OR s.city ILIKE '%' || p_city || '%')
    AND (p_state IS NULL OR s.state = p_state)
    AND (p_is_active IS NULL OR s.is_active = p_is_active)
  ORDER BY s.company_name ASC, s.id ASC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: link_sale_to_partner_manual(text, text, text, boolean, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.link_sale_to_partner_manual(p_sale_order_id text, p_partner_id text, p_notes text DEFAULT NULL::text, p_override boolean DEFAULT false, p_override_reason text DEFAULT NULL::text) RETURNS jsonb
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

  v_first_sale_order_id bigint;

  v_existing_attribution_id bigint;
  v_existing_partner_id bigint;

  v_attribution_id bigint;
  v_attribution_type text;

BEGIN

  ------------------------------------------------------------
  -- 1. Override
  ------------------------------------------------------------

  v_override_reason :=
    NULLIF(
      BTRIM(COALESCE(p_override_reason, '')),
      ''
    );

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


  ------------------------------------------------------------
  -- 2. IDs
  ------------------------------------------------------------

  BEGIN
    v_sale_order_id :=
      BTRIM(p_sale_order_id)::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,
        'reason', 'invalid_sale_order_id'
      );
  END;

  BEGIN
    v_partner_id :=
      BTRIM(p_partner_id)::bigint;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,
        'reason', 'invalid_partner_id'
      );
  END;


  ------------------------------------------------------------
  -- 3. Parceiro
  ------------------------------------------------------------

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


  ------------------------------------------------------------
  -- 4. Venda paga
  ------------------------------------------------------------

  SELECT
    ps.client_id,

    regexp_replace(
      COALESCE(c.phone, ''),
      '[^0-9]',
      '',
      'g'
    ),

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


  ------------------------------------------------------------
  -- 5. Telefone
  ------------------------------------------------------------

  IF v_phone IS NULL OR v_phone = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'client_without_phone',
      'sale_order_id', v_sale_order_id,
      'client_id', v_client_id
    );
  END IF;


  ------------------------------------------------------------
  -- 6. Lock
  ------------------------------------------------------------

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_phone, 0)
  );


  ------------------------------------------------------------
  -- 7. Venda já vinculada
  ------------------------------------------------------------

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

      'sale_order_id',
        v_sale_order_id,

      'partner_id',
        v_existing_partner_id,

      'attribution_id',
        v_existing_attribution_id
    );
  END IF;


  ------------------------------------------------------------
  -- 8. Cliente já tem aquisição?
  --
  -- Override NÃO ignora esta regra.
  ------------------------------------------------------------

  SELECT
    asa.id,
    asa.athlete_id
  INTO
    v_existing_attribution_id,
    v_existing_partner_id
  FROM contacts.athlete_sale_attributions asa
  WHERE asa.phone = v_phone
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'linked', false,
      'reason', 'client_already_acquired',

      'attribution_id',
        v_existing_attribution_id,

      'current_partner_id',
        v_existing_partner_id,

      'phone',
        v_phone
    );
  END IF;


  ------------------------------------------------------------
  -- 9. Procura vínculo histórico do lead
  ------------------------------------------------------------

  SELECT
    al.*
  INTO
    v_lead
  FROM contacts.athlete_leads al
  WHERE al.athlete_id = v_partner_id

    AND regexp_replace(
          COALESCE(al.phone, ''),
          '[^0-9]',
          '',
          'g'
        ) = v_phone

  ORDER BY
    al.is_active DESC,
    al.created_at DESC,
    al.id DESC

  LIMIT 1;


  ------------------------------------------------------------
  -- 10. COMPORTAMENTO NORMAL
  ------------------------------------------------------------

  IF v_override = false THEN

    -- No fluxo normal o lead é obrigatório e precisava estar
    -- vinculado ao parceiro no momento da venda.

    SELECT
      al.*
    INTO
      v_lead
    FROM contacts.athlete_leads al

    WHERE al.athlete_id = v_partner_id

      AND regexp_replace(
            COALESCE(al.phone, ''),
            '[^0-9]',
            '',
            'g'
          ) = v_phone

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

        'reason',
          'lead_not_linked_to_partner_at_sale_time',

        'sale_order_id',
          v_sale_order_id,

        'partner_id',
          v_partner_id,

        'phone',
          v_phone
      );
    END IF;


    ----------------------------------------------------------
    -- Primeira compra depois do vínculo
    ----------------------------------------------------------

    SELECT
      ps.sale_order_id
    INTO
      v_first_sale_order_id
    FROM orders.v_paid_sales ps

    INNER JOIN contacts.clients c
      ON c.id = ps.client_id

    WHERE regexp_replace(
            COALESCE(c.phone, ''),
            '[^0-9]',
            '',
            'g'
          ) = v_phone

      AND ps.sold_at >= v_lead.created_at

      AND (
        v_lead.ended_at IS NULL
        OR ps.sold_at < v_lead.ended_at
      )

    ORDER BY
      ps.sold_at ASC,
      ps.sale_order_id ASC

    LIMIT 1;


    IF v_first_sale_order_id IS NULL THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,

        'reason',
          'no_paid_sale_after_lead_link',

        'sale_order_id',
          v_sale_order_id,

        'partner_id',
          v_partner_id,

        'phone',
          v_phone,

        'first_sale_order_id',
          NULL
      );
    END IF;


    IF v_first_sale_order_id <> v_sale_order_id THEN
      RETURN jsonb_build_object(
        'success', false,
        'linked', false,

        'reason',
          'not_first_paid_sale_after_lead_link',

        'sale_order_id',
          v_sale_order_id,

        'first_sale_order_id',
          v_first_sale_order_id,

        'partner_id',
          v_partner_id,

        'phone',
          v_phone
      );
    END IF;

  ELSE

    ----------------------------------------------------------
    -- OVERRIDE
    --
    -- Não exige lead.
    -- Não exige janela temporal.
    -- Não exige ser a primeira venda depois do lead.
    ----------------------------------------------------------

    IF v_lead.id IS NOT NULL THEN

      SELECT
        ps.sale_order_id
      INTO
        v_first_sale_order_id

      FROM orders.v_paid_sales ps

      INNER JOIN contacts.clients c
        ON c.id = ps.client_id

      WHERE regexp_replace(
              COALESCE(c.phone, ''),
              '[^0-9]',
              '',
              'g'
            ) = v_phone

        AND ps.sold_at >= v_lead.created_at

        AND (
          v_lead.ended_at IS NULL
          OR ps.sold_at < v_lead.ended_at
        )

      ORDER BY
        ps.sold_at ASC,
        ps.sale_order_id ASC

      LIMIT 1;

    ELSE

      v_first_sale_order_id := NULL;

    END IF;

  END IF;


  ------------------------------------------------------------
  -- 11. Tipo
  ------------------------------------------------------------

  v_attribution_type :=
    CASE
      WHEN v_override
        THEN 'manual_override'
      ELSE 'manual'
    END;


  ------------------------------------------------------------
  -- 12. Salva
  ------------------------------------------------------------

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

    CASE
      WHEN v_lead.id IS NOT NULL
        THEN v_lead.id
      ELSE NULL
    END,

    v_sale_order_id,
    v_client_id,
    v_phone,
    v_sale_amount,
    v_sold_at,

    'manual',
    v_attribution_type,

    NULLIF(
      BTRIM(COALESCE(p_notes, '')),
      ''
    ),

    CASE
      WHEN v_override
        THEN v_override_reason
      ELSE NULL
    END
  )
  RETURNING id
  INTO v_attribution_id;


  ------------------------------------------------------------
  -- 13. Retorno
  ------------------------------------------------------------

  RETURN jsonb_build_object(
    'success', true,
    'linked', true,
    'already_linked', false,

    'reason',
      CASE
        WHEN v_override
          THEN 'manual_override_created'
        ELSE 'manual_acquisition_link_created'
      END,

    'attribution_type',
      v_attribution_type,

    'attribution_id',
      v_attribution_id,

    'sale_order_id',
      v_sale_order_id,

    'client_id',
      v_client_id,

    'phone',
      v_phone,

    'partner_id',
      v_partner_id,

    'partner_name',
      v_partner_name,

    'profile_type',
      v_profile_type::text,

    'athlete_lead_id',
      v_lead.id,

    'had_partner_lead',
      (v_lead.id IS NOT NULL),

    'sale_amount',
      v_sale_amount,

    'sold_at',
      v_sold_at,

    'first_sale_order_id',
      v_first_sale_order_id,

    'attribution_source',
      'manual',

    'override',
      v_override,

    'override_reason',
      CASE
        WHEN v_override
          THEN v_override_reason
        ELSE NULL
      END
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


--
-- Name: normalizar_telefone(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.normalizar_telefone(p_tel text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select case
    when d ~ '^55\d{10,11}$' then substr(d, 3)
    else d
  end
  from (select regexp_replace(coalesce(p_tel, ''), '\D', '', 'g') as d) t;
$_$;


--
-- Name: process_athlete_acquisition_sale(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.process_athlete_acquisition_sale(p_sale_order_id text) RETURNS jsonb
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

  --------------------------------------------------
  -- 1. Valida ID
  --------------------------------------------------

  IF p_sale_order_id IS NULL
     OR trim(p_sale_order_id) = '' THEN

    RAISE EXCEPTION 'sale_order_id é obrigatório';

  END IF;

  v_sale_order_id := p_sale_order_id::bigint;


  --------------------------------------------------
  -- 2. Venda já foi atribuída?
  -- IDPOTÊNCIA
  --------------------------------------------------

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


  --------------------------------------------------
  -- 3. Busca a venda PAGA
  --------------------------------------------------

  SELECT
    vps.client_id,
    regexp_replace(
      COALESCE(c.phone, ''),
      '[^0-9]',
      '',
      'g'
    ),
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


  --------------------------------------------------
  -- 4. Não encontrou venda paga
  --------------------------------------------------

  IF v_client_id IS NULL THEN

    RETURN jsonb_build_object(
      'success', true,
      'attributed', false,
      'already_processed', false,
      'reason', 'paid_sale_not_found',
      'sale_order_id', v_sale_order_id
    );

  END IF;


  --------------------------------------------------
  -- 5. Cliente sem telefone
  --------------------------------------------------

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


  --------------------------------------------------
  -- 6. Lock por telefone
  --
  -- Evita duas vendas do mesmo cliente sendo
  -- processadas simultaneamente.
  --------------------------------------------------

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_phone, 0)
  );


  --------------------------------------------------
  -- 7. Telefone já foi adquirido antes?
  --
  -- REGRA B:
  -- cliente só pode gerar aquisição uma vez.
  --------------------------------------------------

  SELECT id
  INTO v_attribution_id
  FROM contacts.athlete_sale_attributions
  WHERE phone = v_phone
  LIMIT 1;

  IF v_attribution_id IS NOT NULL THEN

    RETURN jsonb_build_object(
      'success', true,
      'attributed', false,
      'already_processed', false,
      'reason', 'customer_already_acquired',
      'sale_order_id', v_sale_order_id,
      'client_id', v_client_id,
      'phone', v_phone,
      'previous_attribution_id', v_attribution_id
    );

  END IF;


  --------------------------------------------------
  -- 8. Localiza vínculo válido no momento da venda
  --------------------------------------------------

  SELECT
    al.id,
    al.athlete_id
  INTO
    v_athlete_lead_id,
    v_athlete_id
  FROM contacts.athlete_leads al
  WHERE regexp_replace(
          COALESCE(al.phone, ''),
          '[^0-9]',
          '',
          'g'
        ) = v_phone

    -- vínculo precisa existir ANTES da venda
    AND al.created_at <= v_sold_at

    -- e ainda precisava estar válido naquele momento
    AND (
      al.ended_at IS NULL
      OR al.ended_at > v_sold_at
    )

  ORDER BY al.created_at DESC
  LIMIT 1;


  --------------------------------------------------
  -- 9. Não existia vínculo válido
  --------------------------------------------------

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


  --------------------------------------------------
  -- 10. Registra aquisição
  --------------------------------------------------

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


  --------------------------------------------------
  -- 11. Retorno
  --------------------------------------------------

  RETURN jsonb_build_object(
    'success', true,
    'attributed', true,
    'already_processed', false,
    'reason', 'first_acquisition_sale',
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


--
-- Name: search_clients_with_address(text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.search_clients_with_address(p_search text DEFAULT NULL::text) RETURNS TABLE(client_id bigint, full_name text, phone text, street text, number text, complement text, neighborhood text, city text, state text, zip_code text, full_address text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
begin

return query

with ranked_clients as (

select
  c.*,

  case
    when p_search is null
      or trim(p_search) = ''
    then 1

    else greatest(
      similarity(lower(c.full_name), lower(p_search)),
      similarity(coalesce(c.phone,''), p_search),
      similarity(coalesce(c.cpf,''), p_search),
      similarity(lower(coalesce(c.email,'')), lower(p_search))
    )
  end as score

from contacts.clients c

where
  c.is_active = true

and (

  p_search is null
  or trim(p_search) = ''

  or lower(c.full_name) % lower(p_search)

  or coalesce(c.phone,'')
    ilike '%' || p_search || '%'

  or coalesce(c.cpf,'')
    ilike '%' || p_search || '%'

  or lower(coalesce(c.email,''))
    ilike '%' || lower(p_search) || '%'

)

)

select

  c.id,
  c.full_name,
  c.phone,

  coalesce(nullif(c.delivery_street,''), c.main_street),
  coalesce(nullif(c.delivery_number,''), c.main_number),
  coalesce(nullif(c.delivery_complement,''), c.main_complement),
  coalesce(nullif(c.delivery_neighborhood,''), c.main_neighborhood),
  coalesce(nullif(c.delivery_city,''), c.main_city),
  coalesce(nullif(c.delivery_state,''), c.main_state),
  coalesce(nullif(c.delivery_zip_code,''), c.main_zip_code),

  concat_ws(
    ', ',

    coalesce(nullif(c.delivery_street,''), c.main_street),

    coalesce(nullif(c.delivery_number,''), c.main_number),

    nullif(
      coalesce(
        c.delivery_complement,
        c.main_complement
      ),
      ''
    ),

    coalesce(nullif(c.delivery_neighborhood,''), c.main_neighborhood),

    coalesce(nullif(c.delivery_city,''), c.main_city),

    coalesce(nullif(c.delivery_state,''), c.main_state),

    coalesce(nullif(c.delivery_zip_code,''), c.main_zip_code)

  ) as full_address

from ranked_clients c

order by
  c.score desc,
  c.full_name;

end;
$$;


--
-- Name: update_athlete(text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.update_athlete(p_athlete_id text, p_name text DEFAULT NULL::text, p_product_brands text DEFAULT NULL::text, p_barter_total_cost text DEFAULT NULL::text, p_sponsorship_expiration_date text DEFAULT NULL::text, p_is_active text DEFAULT NULL::text) RETURNS contacts.athletes
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_athlete contacts.athletes;
BEGIN
  UPDATE contacts.athletes
  SET
    name = COALESCE(NULLIF(trim(p_name), ''), name),

    product_brands = CASE
      WHEN p_product_brands IS NULL OR trim(p_product_brands) = ''
        THEN product_brands
      ELSE ARRAY(
        SELECT jsonb_array_elements_text(p_product_brands::jsonb)
      )
    END,

    barter_total_cost = CASE
      WHEN p_barter_total_cost IS NULL OR trim(p_barter_total_cost) = ''
        THEN barter_total_cost
      ELSE p_barter_total_cost::numeric
    END,

    sponsorship_expiration_date = CASE
      WHEN p_sponsorship_expiration_date IS NULL
        OR trim(p_sponsorship_expiration_date) = ''
        THEN sponsorship_expiration_date
      ELSE p_sponsorship_expiration_date::date
    END,

    is_active = CASE
      WHEN p_is_active IS NULL OR trim(p_is_active) = ''
        THEN is_active
      ELSE p_is_active::boolean
    END,

    updated_at = now()

  WHERE id = p_athlete_id::bigint

  RETURNING *
  INTO v_athlete;

  IF v_athlete.id IS NULL THEN
    RAISE EXCEPTION 'Atleta não encontrado';
  END IF;

  RETURN v_athlete;
END;
$$;


--
-- Name: update_athlete_lead(text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.update_athlete_lead(p_lead_id text, p_athlete_id text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_is_active text DEFAULT NULL::text) RETURNS contacts.athlete_leads
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
DECLARE
  v_lead contacts.athlete_leads;
  v_phone text;
BEGIN
  -- Normaliza telefone, caso tenha sido enviado
  IF p_phone IS NOT NULL AND trim(p_phone) <> '' THEN
    v_phone := regexp_replace(
      p_phone,
      '[^0-9]',
      '',
      'g'
    );

    IF v_phone = '' THEN
      RAISE EXCEPTION 'Telefone inválido';
    END IF;
  END IF;

  -- Caso altere o atleta, verifica se ele existe
  IF p_athlete_id IS NOT NULL AND trim(p_athlete_id) <> '' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM contacts.athletes
      WHERE id = p_athlete_id::bigint
    ) THEN
      RAISE EXCEPTION 'Atleta não encontrado';
    END IF;
  END IF;

  UPDATE contacts.athlete_leads
  SET
    athlete_id = CASE
      WHEN p_athlete_id IS NULL OR trim(p_athlete_id) = ''
        THEN athlete_id
      ELSE p_athlete_id::bigint
    END,

    phone = CASE
      WHEN p_phone IS NULL OR trim(p_phone) = ''
        THEN phone
      ELSE v_phone
    END,

    is_active = CASE
      WHEN p_is_active IS NULL OR trim(p_is_active) = ''
        THEN is_active
      ELSE p_is_active::boolean
    END,

    updated_at = now()

  WHERE id = p_lead_id::bigint

  RETURNING *
  INTO v_lead;

  IF v_lead.id IS NULL THEN
    RAISE EXCEPTION 'Lead não encontrado';
  END IF;

  RETURN v_lead;

EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Este telefone já está cadastrado para este atleta';
END;
$$;


--
-- Name: update_client_delivery_address_by_phone(text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.update_client_delivery_address_by_phone(p_phone text, p_delivery_street text, p_delivery_number text, p_delivery_neighborhood text, p_delivery_city text, p_delivery_state text, p_delivery_zip_code text, p_delivery_complement text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'public'
    AS $$
declare
  v_phone_digits text;
  v_client_id bigint;
  v_updated_client contacts.clients%rowtype;
begin
  -- Normaliza telefone recebido
  v_phone_digits := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');

  if v_phone_digits is null then
    raise exception 'p_phone é obrigatório';
  end if;

  -- Busca cliente pelo telefone normalizado
  select c.id
    into v_client_id
  from contacts.clients c
  where regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = v_phone_digits
  order by c.id desc
  limit 1;

  if v_client_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'client_not_found',
      'message', 'Cliente não encontrado para o telefone informado'
    );
  end if;

  -- Atualiza endereço de entrega
  update contacts.clients c
  set
    delivery_street = p_delivery_street,
    delivery_number = p_delivery_number,
    delivery_neighborhood = p_delivery_neighborhood,
    delivery_city = p_delivery_city,
    delivery_state = p_delivery_state,
    delivery_zip_code = p_delivery_zip_code,
    delivery_complement = p_delivery_complement,
    updated_at = now()
  where c.id = v_client_id
  returning *
  into v_updated_client;

  return jsonb_build_object(
    'success', true,
    'message', 'Endereço de entrega atualizado com sucesso',
    'client', jsonb_build_object(
      'id', v_updated_client.id,
      'full_name', v_updated_client.full_name,
      'phone', v_updated_client.phone,
      'delivery_address', jsonb_build_object(
        'street', v_updated_client.delivery_street,
        'number', v_updated_client.delivery_number,
        'neighborhood', v_updated_client.delivery_neighborhood,
        'city', v_updated_client.delivery_city,
        'state', v_updated_client.delivery_state,
        'zip_code', v_updated_client.delivery_zip_code,
        'complement', v_updated_client.delivery_complement
      )
    )
  );
end;
$$;


--
-- Name: update_partner_with_products_1(text, text, jsonb, numeric, date, date, jsonb, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.update_partner_with_products_1(p_partner_id text, p_name text, p_product_brands jsonb, p_barter_total_cost numeric, p_product_received_date date, p_sponsorship_expiration_date date, p_new_items jsonb DEFAULT '[]'::jsonb, p_user_id text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'contacts', 'catalog', 'inventory', 'sessions_hub', 'public'
    AS $$
DECLARE

  -- Parceiro
  v_partner_id bigint;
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

  IF p_barter_total_cost IS NULL
     OR p_barter_total_cost <= 0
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

  IF p_product_received_date IS NULL THEN

    RETURN jsonb_build_object(
      'success', false,
      'reason', 'product_received_date_required',
      'message', 'A data de retirada dos produtos é obrigatória.'
    );

  END IF;


  -- =========================================================
  -- 5. VALIDA DATA DE VENCIMENTO
  -- =========================================================

  IF p_sponsorship_expiration_date IS NULL THEN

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
  -- 10. PROCURA ACORDO ATIVO
  -- =========================================================

  SELECT
    COUNT(*)
  INTO
    v_active_agreements_count
  FROM contacts.partner_agreements pa
  WHERE pa.partner_id = v_partner_id
    AND pa.status = 'active';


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
      AND pa.status = 'active'
    ORDER BY pa.created_at DESC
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
$$;


--
-- Name: upsert_client(bigint, bigint, bigint, text, text, date, text, text, text, text, text, numeric, numeric, text, text, text, text, text, text, text, text, text, text, text, text, text, text); Type: FUNCTION; Schema: contacts; Owner: -
--

CREATE FUNCTION contacts.upsert_client(p_id bigint DEFAULT NULL::bigint, p_contact_type_id bigint DEFAULT NULL::bigint, p_seller_id bigint DEFAULT NULL::bigint, p_full_name text DEFAULT NULL::text, p_cpf text DEFAULT NULL::text, p_birth_date date DEFAULT NULL::date, p_email text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_contact_source text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_sex text DEFAULT NULL::text, p_weight numeric DEFAULT NULL::numeric, p_height numeric DEFAULT NULL::numeric, p_main_street text DEFAULT NULL::text, p_main_number text DEFAULT NULL::text, p_main_neighborhood text DEFAULT NULL::text, p_main_city text DEFAULT NULL::text, p_main_state text DEFAULT NULL::text, p_main_zip_code text DEFAULT NULL::text, p_main_complement text DEFAULT NULL::text, p_delivery_street text DEFAULT NULL::text, p_delivery_number text DEFAULT NULL::text, p_delivery_neighborhood text DEFAULT NULL::text, p_delivery_city text DEFAULT NULL::text, p_delivery_state text DEFAULT NULL::text, p_delivery_zip_code text DEFAULT NULL::text, p_delivery_complement text DEFAULT NULL::text) RETURNS contacts.clients
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_client contacts.clients%ROWTYPE;
  v_client_id bigint;
  v_height integer;
BEGIN
  /*
    Normalização de altura:
    - 1.75 => 175
    - 1,75 não chega como numeric via JSON; precisa vir 1.75
    - 175 => 175
  */
  v_height :=
    CASE
      WHEN p_height IS NULL THEN NULL
      WHEN p_height > 0 AND p_height < 3 THEN round(p_height * 100)::integer
      ELSE round(p_height)::integer
    END;

  /*
    Regra de identificação para upsert:
    1) id
    2) cpf
    3) email
  */

  IF p_id IS NOT NULL THEN
    SELECT c.id
      INTO v_client_id
      FROM contacts.clients c
     WHERE c.id = p_id
     LIMIT 1;
  END IF;

  IF v_client_id IS NULL AND p_cpf IS NOT NULL AND btrim(p_cpf) <> '' THEN
    SELECT c.id
      INTO v_client_id
      FROM contacts.clients c
     WHERE c.cpf = p_cpf
     ORDER BY c.id DESC
     LIMIT 1;
  END IF;

  IF v_client_id IS NULL AND p_email IS NOT NULL AND btrim(p_email) <> '' THEN
    SELECT c.id
      INTO v_client_id
      FROM contacts.clients c
     WHERE lower(c.email) = lower(p_email)
     ORDER BY c.id DESC
     LIMIT 1;
  END IF;

  IF v_client_id IS NOT NULL THEN
    UPDATE contacts.clients c
       SET contact_type_id       = COALESCE(p_contact_type_id, c.contact_type_id),
           seller_id             = COALESCE(p_seller_id, c.seller_id),
           full_name             = COALESCE(NULLIF(btrim(p_full_name), ''), c.full_name),
           cpf                   = COALESCE(NULLIF(btrim(p_cpf), ''), c.cpf),
           birth_date            = COALESCE(p_birth_date, c.birth_date),
           email                 = COALESCE(NULLIF(btrim(p_email), ''), c.email),
           phone                 = COALESCE(NULLIF(btrim(p_phone), ''), c.phone),
           contact_source        = COALESCE(NULLIF(btrim(p_contact_source), ''), c.contact_source),
           notes                 = COALESCE(p_notes, c.notes),

           sex                   = COALESCE(NULLIF(btrim(p_sex), ''), c.sex),
           weight                = COALESCE(p_weight, c.weight),
           height                = COALESCE(v_height, c.height),

           main_street           = COALESCE(NULLIF(btrim(p_main_street), ''), c.main_street),
           main_number           = COALESCE(NULLIF(btrim(p_main_number), ''), c.main_number),
           main_neighborhood     = COALESCE(NULLIF(btrim(p_main_neighborhood), ''), c.main_neighborhood),
           main_city             = COALESCE(NULLIF(btrim(p_main_city), ''), c.main_city),
           main_state            = COALESCE(NULLIF(btrim(p_main_state), ''), c.main_state),
           main_zip_code         = COALESCE(NULLIF(btrim(p_main_zip_code), ''), c.main_zip_code),
           main_complement       = COALESCE(NULLIF(btrim(p_main_complement), ''), c.main_complement),

           delivery_street       = COALESCE(NULLIF(btrim(p_delivery_street), ''), c.delivery_street),
           delivery_number       = COALESCE(NULLIF(btrim(p_delivery_number), ''), c.delivery_number),
           delivery_neighborhood = COALESCE(NULLIF(btrim(p_delivery_neighborhood), ''), c.delivery_neighborhood),
           delivery_city         = COALESCE(NULLIF(btrim(p_delivery_city), ''), c.delivery_city),
           delivery_state        = COALESCE(NULLIF(btrim(p_delivery_state), ''), c.delivery_state),
           delivery_zip_code     = COALESCE(NULLIF(btrim(p_delivery_zip_code), ''), c.delivery_zip_code),
           delivery_complement   = COALESCE(NULLIF(btrim(p_delivery_complement), ''), c.delivery_complement),

           updated_at            = now()
     WHERE c.id = v_client_id
     RETURNING c.* INTO v_client;

    RETURN v_client;
  END IF;

  IF p_contact_type_id IS NULL THEN
    RAISE EXCEPTION 'contact_type_id is required for insert';
  END IF;

  IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
    RAISE EXCEPTION 'full_name is required for insert';
  END IF;

  INSERT INTO contacts.clients (
    contact_type_id,
    seller_id,
    full_name,
    cpf,
    birth_date,
    email,
    phone,
    contact_source,
    notes,

    sex,
    weight,
    height,

    main_street,
    main_number,
    main_neighborhood,
    main_city,
    main_state,
    main_zip_code,
    main_complement,

    delivery_street,
    delivery_number,
    delivery_neighborhood,
    delivery_city,
    delivery_state,
    delivery_zip_code,
    delivery_complement
  )
  VALUES (
    p_contact_type_id,
    p_seller_id,
    btrim(p_full_name),
    NULLIF(btrim(p_cpf), ''),
    p_birth_date,
    NULLIF(btrim(p_email), ''),
    NULLIF(btrim(p_phone), ''),
    NULLIF(btrim(p_contact_source), ''),
    p_notes,

    NULLIF(btrim(p_sex), ''),
    p_weight,
    v_height,

    NULLIF(btrim(p_main_street), ''),
    NULLIF(btrim(p_main_number), ''),
    NULLIF(btrim(p_main_neighborhood), ''),
    NULLIF(btrim(p_main_city), ''),
    NULLIF(btrim(p_main_state), ''),
    NULLIF(btrim(p_main_zip_code), ''),
    NULLIF(btrim(p_main_complement), ''),

    NULLIF(btrim(p_delivery_street), ''),
    NULLIF(btrim(p_delivery_number), ''),
    NULLIF(btrim(p_delivery_neighborhood), ''),
    NULLIF(btrim(p_delivery_city), ''),
    NULLIF(btrim(p_delivery_state), ''),
    NULLIF(btrim(p_delivery_zip_code), ''),
    NULLIF(btrim(p_delivery_complement), '')
  )
  RETURNING * INTO v_client;

  RETURN v_client;
END;
$$;


--
-- Name: movement_types; Type: TABLE; Schema: inventory; Owner: -
--

CREATE TABLE inventory.movement_types (
    id bigint NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    operation text NOT NULL,
    CONSTRAINT chk_movement_types_operation CHECK ((operation = ANY (ARRAY['in'::text, 'out'::text])))
);


--
-- Name: create_movement_type(text, text, text); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.create_movement_type(p_code text, p_name text, p_operation text) RETURNS inventory.movement_types
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'inventory', 'public'
    AS $$
DECLARE
  v_movement_type inventory.movement_types;
BEGIN
  IF p_code IS NULL OR btrim(p_code) = '' THEN
    RAISE EXCEPTION 'code é obrigatório';
  END IF;

  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'name é obrigatório';
  END IF;

  IF p_operation IS NULL OR btrim(p_operation) = '' THEN
    RAISE EXCEPTION 'operation é obrigatório';
  END IF;

  IF p_operation NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'operation deve ser in ou out';
  END IF;

  INSERT INTO inventory.movement_types (
    code,
    name,
    operation
  )
  VALUES (
    p_code,
    p_name,
    p_operation
  )
  ON CONFLICT (code)
  DO UPDATE SET
    name = EXCLUDED.name,
    operation = EXCLUDED.operation
  RETURNING * INTO v_movement_type;

  RETURN v_movement_type;
END;
$$;


--
-- Name: stock_movements; Type: TABLE; Schema: inventory; Owner: -
--

CREATE TABLE inventory.stock_movements (
    quantity numeric(14,3) NOT NULL,
    unit_cost numeric(14,2),
    reference_type text,
    notes text,
    moved_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    product_id bigint NOT NULL,
    id bigint NOT NULL,
    reference_id bigint,
    movement_type_id bigint,
    user_id uuid,
    CONSTRAINT chk_qty_non_zero CHECK ((quantity <> (0)::numeric))
);


--
-- Name: create_stock_movement(bigint, bigint, numeric, numeric, text, bigint, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.create_stock_movement(p_product_id bigint, p_movement_type_id bigint, p_quantity numeric, p_unit_cost numeric DEFAULT NULL::numeric, p_reference_type text DEFAULT NULL::text, p_reference_id bigint DEFAULT NULL::bigint, p_notes text DEFAULT NULL::text, p_moved_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_user_id uuid DEFAULT NULL::uuid) RETURNS inventory.stock_movements
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'inventory', 'public'
    AS $$
declare
  v_stock_movement inventory.stock_movements;
  v_operation text;
  v_signed_quantity numeric;
  v_current_stock numeric;
  v_abs_quantity numeric;
begin
  if p_product_id is null then
    raise exception 'product_id é obrigatório';
  end if;

  if p_movement_type_id is null then
    raise exception 'movement_type_id é obrigatório';
  end if;

  if p_quantity is null or p_quantity = 0 then
    raise exception 'quantity deve ser diferente de zero';
  end if;

  select mt.operation
    into v_operation
  from inventory.movement_types mt
  where mt.id = p_movement_type_id;

  if v_operation is null then
    raise exception 'movement_type_id % não encontrado', p_movement_type_id;
  end if;

  v_abs_quantity := abs(p_quantity);

  if v_operation = 'in' then
    v_signed_quantity := v_abs_quantity;
  elsif v_operation = 'out' then
    v_signed_quantity := -v_abs_quantity;
  else
    raise exception 'operation inválida para movement_type_id %', p_movement_type_id;
  end if;

  if v_signed_quantity < 0 then
    select coalesce(sb.quantity, 0)
      into v_current_stock
    from inventory.stock_balances sb
    where sb.product_id = p_product_id;

    if coalesce(v_current_stock, 0) < v_abs_quantity then
      raise exception 'Estoque insuficiente. Atual: %, tentando sair: %', v_current_stock, v_abs_quantity;
    end if;
  end if;

  insert into inventory.stock_movements (
    product_id,
    movement_type_id,
    quantity,
    unit_cost,
    reference_type,
    reference_id,
    notes,
    moved_at,
    created_at,
    user_id
  )
  values (
    p_product_id,
    p_movement_type_id,
    v_signed_quantity,
    p_unit_cost,
    p_reference_type,
    p_reference_id,
    p_notes,
    coalesce(p_moved_at, now()),
    now(),
    p_user_id
  )
  returning * into v_stock_movement;

  insert into inventory.stock_balances (
    product_id,
    quantity,
    updated_at
  )
  values (
    p_product_id,
    v_signed_quantity,
    now()
  )
  on conflict (product_id)
  do update
  set
    quantity = inventory.stock_balances.quantity + excluded.quantity,
    updated_at = now();

  return v_stock_movement;
end;
$$;


--
-- Name: get_inventory_movements(date, date); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.get_inventory_movements(p_start_date date, p_end_date date) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'inventory', 'catalog', 'contacts', 'orders', 'public'
    AS $$
DECLARE
    v_result JSONB;
BEGIN
    WITH movements_base AS (
        SELECT
            sm.id,
            sm.product_id,
            p.name AS product_name,
            p.code AS product_sku,
            mt.id AS movement_type_id,
            mt.name AS movement_name,
            mt.operation,
            sm.quantity,
            sm.unit_cost,
            sm.notes,
            sm.reference_type,
            sm.reference_id,
            sm.user_id,
            sm.moved_at,
            sm.created_at,
            COALESCE(
                seller_user.name,
                CASE
                    WHEN sm.reference_type = 'sale_order' THEN seller_order.name
                END,
                'Sistema'
            ) AS responsible,
            CASE
                WHEN sm.reference_type = 'sale_order' THEN
                    'Pedido de venda #' || sm.reference_id::text
                WHEN sm.reference_type = 'purchase_order' THEN
                    'Pedido de compra #' || sm.reference_id::text
                WHEN sm.reference_type = 'manual_adjustment_in' THEN
                    'Ajuste Manual (Entrada)'
                WHEN sm.reference_type = 'manual_adjustment_out' THEN
                    'Ajuste Manual (Saída)'
                ELSE
                    mt.name
            END AS origin
        FROM inventory.stock_movements sm
        INNER JOIN catalog.products p
            ON p.id = sm.product_id
        INNER JOIN inventory.movement_types mt
            ON mt.id = sm.movement_type_id
        LEFT JOIN contacts.sellers seller_user
            ON seller_user.user_id = sm.user_id
        LEFT JOIN orders.sale_orders so
            ON sm.reference_type = 'sale_order'
           AND so.id = sm.reference_id
        LEFT JOIN contacts.sellers seller_order
            ON seller_order.id = so.seller_id
        WHERE sm.moved_at::date BETWEEN p_start_date AND p_end_date
    ),
    summary AS (
        SELECT
            COUNT(*)::BIGINT AS total_movements,
            COALESCE(SUM(CASE WHEN operation = 'in' THEN quantity ELSE 0 END), 0) AS entries,
            COALESCE(SUM(CASE WHEN operation = 'out' THEN ABS(quantity) ELSE 0 END), 0) AS exits
        FROM movements_base
    ),
    current_stock AS (
        SELECT
            COALESCE(SUM(quantity), 0) AS current_stock
        FROM inventory.stock_balances
    ),
    filters AS (
        SELECT
            COALESCE(
                (
                    SELECT jsonb_agg(value ORDER BY value)
                    FROM (
                        SELECT DISTINCT responsible AS value
                        FROM movements_base
                    ) t
                ),
                '[]'::jsonb
            ) AS responsibles,
            COALESCE(
                (
                    SELECT jsonb_agg(value ORDER BY value)
                    FROM (
                        SELECT DISTINCT origin AS value
                        FROM movements_base
                    ) t
                ),
                '[]'::jsonb
            ) AS origins
    ),
    movements_json AS (
        SELECT
            COALESCE(
                jsonb_agg(
                    jsonb_build_object(
                        'id', id,
                        'product', jsonb_build_object(
                            'id', product_id,
                            'name', product_name,
                            'sku', product_sku
                        ),
                        'movement', jsonb_build_object(
                            'id', movement_type_id,
                            'name', movement_name,
                            'operation', operation
                        ),
                        'responsible', responsible,
                        'quantity', quantity,
                        'unit_cost', unit_cost,
                        'origin', origin,
                        'observation', notes,
                        'reference_type', reference_type,
                        'reference_id', reference_id,
                        'moved_at', moved_at,
                        'created_at', created_at
                    )
                    ORDER BY moved_at DESC
                ),
                '[]'::jsonb
            ) AS movements
        FROM movements_base
    )
    SELECT jsonb_build_object(
        'period',
        jsonb_build_object(
            'start_date', p_start_date,
            'end_date', p_end_date
        ),
        'summary',
        jsonb_build_object(
            'total_movements', s.total_movements,
            'entries', s.entries,
            'exits', s.exits,
            'current_stock', cs.current_stock
        ),
        'filters',
        jsonb_build_object(
            'responsibles', f.responsibles,
            'origins', f.origins
        ),
        'movements',
        mj.movements
    )
    INTO v_result
    FROM summary s
    CROSS JOIN current_stock cs
    CROSS JOIN filters f
    CROSS JOIN movements_json mj;

    RETURN v_result;
END;
$$;


--
-- Name: get_movement_types(bigint, text, text, text, integer, integer); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.get_movement_types(p_id bigint DEFAULT NULL::bigint, p_code text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_operation text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF inventory.movement_types
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'inventory', 'public'
    AS $$
  SELECT mt.*
  FROM inventory.movement_types mt
  WHERE (p_id IS NULL OR mt.id = p_id)
    AND (p_code IS NULL OR mt.code ILIKE '%' || p_code || '%')
    AND (p_name IS NULL OR mt.name ILIKE '%' || p_name || '%')
    AND (p_operation IS NULL OR mt.operation = p_operation)
  ORDER BY mt.name ASC, mt.id ASC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_stock_movements(bigint, bigint, bigint, text, bigint, text, timestamp with time zone, timestamp with time zone, integer, integer); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.get_stock_movements(p_id bigint DEFAULT NULL::bigint, p_product_id bigint DEFAULT NULL::bigint, p_movement_type_id bigint DEFAULT NULL::bigint, p_reference_type text DEFAULT NULL::text, p_reference_id bigint DEFAULT NULL::bigint, p_notes text DEFAULT NULL::text, p_moved_at_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_moved_at_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF inventory.stock_movements
    LANGUAGE sql STABLE
    AS $$
  SELECT sm.*
  FROM inventory.stock_movements sm
  WHERE (p_id IS NULL OR sm.id = p_id)
    AND (p_product_id IS NULL OR sm.product_id = p_product_id)
    AND (p_movement_type_id IS NULL OR sm.movement_type_id = p_movement_type_id)
    AND (p_reference_type IS NULL OR sm.reference_type ILIKE '%' || p_reference_type || '%')
    AND (p_reference_id IS NULL OR sm.reference_id = p_reference_id)
    AND (p_notes IS NULL OR sm.notes ILIKE '%' || p_notes || '%')
    AND (p_moved_at_from IS NULL OR sm.moved_at >= p_moved_at_from)
    AND (p_moved_at_to IS NULL OR sm.moved_at <= p_moved_at_to)
  ORDER BY sm.moved_at DESC, sm.id DESC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_stock_movements_with_user(bigint, bigint, bigint, text, bigint, text, timestamp with time zone, timestamp with time zone, integer, integer); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.get_stock_movements_with_user(p_id bigint DEFAULT NULL::bigint, p_product_id bigint DEFAULT NULL::bigint, p_movement_type_id bigint DEFAULT NULL::bigint, p_reference_type text DEFAULT NULL::text, p_reference_id bigint DEFAULT NULL::bigint, p_notes text DEFAULT NULL::text, p_moved_at_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_moved_at_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS TABLE(quantity numeric, unit_cost numeric, reference_type text, notes text, moved_at timestamp with time zone, created_at timestamp with time zone, product_id bigint, id bigint, reference_id bigint, movement_type_id bigint, user_id uuid, responsible_name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  SELECT
    sm.quantity,
    sm.unit_cost,
    sm.reference_type,
    sm.notes,
    sm.moved_at,
    sm.created_at,
    sm.product_id,
    sm.id,
    sm.reference_id,
    sm.movement_type_id,
    sm.user_id,
    u.email AS responsible_name
  FROM inventory.stock_movements sm
  LEFT JOIN sessions_hub.users u
    ON u.id = sm.user_id
  WHERE (p_id IS NULL OR sm.id = p_id)
    AND (p_product_id IS NULL OR sm.product_id = p_product_id)
    AND (p_movement_type_id IS NULL OR sm.movement_type_id = p_movement_type_id)
    AND (p_reference_type IS NULL OR sm.reference_type ILIKE '%' || p_reference_type || '%')
    AND (p_reference_id IS NULL OR sm.reference_id = p_reference_id)
    AND (p_notes IS NULL OR sm.notes ILIKE '%' || p_notes || '%')
    AND (p_moved_at_from IS NULL OR sm.moved_at >= p_moved_at_from)
    AND (p_moved_at_to IS NULL OR sm.moved_at <= p_moved_at_to)
  ORDER BY sm.moved_at DESC, sm.id DESC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: trg_refresh_meta_catalog_stock(); Type: FUNCTION; Schema: inventory; Owner: -
--

CREATE FUNCTION inventory.trg_refresh_meta_catalog_stock() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  perform catalog.refresh_meta_catalog_product(new.product_id);
  return new;
end;
$$;


--
-- Name: 1get_crm_indicators(text, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders."1get_crm_indicators"(p_start_date text DEFAULT NULL::text, p_end_date text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'orders', 'contacts', 'catalog', 'inventory'
    AS $$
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

  v_start_date := nullif(trim(p_start_date), '')::date;
  v_end_date   := nullif(trim(p_end_date), '')::date;

  -- ===========================================================================
  -- TOTAIS GERAIS
  -- ===========================================================================

  select jsonb_build_object(
    'revenue',
      coalesce(sum(ps.total_amount), 0),

    'orders',
      count(*),

    'avg_ticket',
      coalesce(round(avg(ps.total_amount), 2), 0),

    'units',
      coalesce(sum(u.units), 0),

    'unique_clients',
      count(distinct ps.client_id),

    'shipping_total',
      coalesce(sum(ps.shipping_value), 0),

    'insurance_total',
      coalesce(sum(ps.insurance_value), 0),

    'product_revenue',
      coalesce(sum(so.subtotal), 0),

    'discounts_total',
      coalesce(sum(so.discount), 0),

    'net_revenue',
      coalesce(
        sum(
          so.subtotal
          - coalesce(so.discount, 0)
        ),
        0
      ),

    'cmv_total',
      coalesce(sum(oc.cmv), 0),

    'gross_margin_value',
      coalesce(
        sum(
          so.subtotal
          - coalesce(so.discount, 0)
        ),
        0
      )
      -
      coalesce(sum(oc.cmv), 0),

    'gross_margin_pct',
      case
        when coalesce(
          sum(
            so.subtotal
            - coalesce(so.discount, 0)
          ),
          0
        ) > 0
        then round(
          (
            coalesce(
              sum(
                so.subtotal
                - coalesce(so.discount, 0)
              ),
              0
            )
            -
            coalesce(sum(oc.cmv), 0)
          )
          /
          sum(
            so.subtotal
            - coalesce(so.discount, 0)
          )
          * 100,
          1
        )
        else null
      end,

    'pix_revenue',
      coalesce(
        sum(ps.total_amount)
        filter (
          where ps.payment_type = 'pix'
        ),
        0
      ),

    'pix_orders',
      count(*)
      filter (
        where ps.payment_type = 'pix'
      ),

    'card_revenue',
      coalesce(
        sum(ps.total_amount)
        filter (
          where ps.payment_type = 'credit_card'
        ),
        0
      ),

    'card_orders',
      count(*)
      filter (
        where ps.payment_type = 'credit_card'
      ),

    'cash_revenue',
      coalesce(
        sum(ps.total_amount)
        filter (
          where ps.payment_type = 'cash'
        ),
        0
      ),

    'cash_orders',
      count(*)
      filter (
        where ps.payment_type = 'cash'
      ),

    'first_sale_date',
      min(ps.sale_date),

    'last_sale_date',
      max(ps.sale_date)
  )
  into v_totals

  from orders.v_paid_sales ps

  join orders.sale_orders so
    on so.id = ps.sale_order_id

  left join (
    select
      sale_order_id,
      sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) u
    on u.sale_order_id = ps.sale_order_id

  left join (
    select
      soi.sale_order_id,
      sum(
        soi.quantity
        * coalesce(p.cost_price, 0)
      ) as cmv
    from orders.sale_order_items soi
    left join catalog.products p
      on p.id = soi.product_id
    group by soi.sale_order_id
  ) oc
    on oc.sale_order_id = ps.sale_order_id

  where
    (
      v_start_date is null
      or ps.sale_date >= v_start_date
    )
    and
    (
      v_end_date is null
      or ps.sale_date <= v_end_date
    );


  -- ===========================================================================
  -- SÉRIE MENSAL
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'month',
          to_char(m.month_start, 'YYYY-MM'),

        'revenue',
          m.revenue,

        'orders',
          m.orders,

        'avg_ticket',
          m.avg_ticket,

        'units',
          m.units,

        'unique_clients',
          m.unique_clients,

        'new_clients',
          m.new_clients,

        'returning_clients',
          m.returning_clients,

        'new_clients_revenue',
          coalesce(m.new_clients_revenue, 0),

        'returning_clients_revenue',
          coalesce(m.returning_clients_revenue, 0),

        'new_clients_orders',
          m.new_clients_orders,

        'returning_clients_orders',
          m.returning_clients_orders,

        'shipping_total',
          m.shipping_total,

        'shipping_per_order',
          case
            when m.orders > 0
            then round(
              m.shipping_total / m.orders,
              2
            )
            else 0
          end,

        'insurance_total',
          m.insurance_total,

        'pix_revenue',
          coalesce(m.pix_revenue, 0),

        'pix_orders',
          coalesce(m.pix_orders, 0),

        'card_revenue',
          coalesce(m.card_revenue, 0),

        'card_orders',
          coalesce(m.card_orders, 0),

        'cash_revenue',
          coalesce(m.cash_revenue, 0),

        'cash_orders',
          coalesce(m.cash_orders, 0),

        'discounts_total',
          m.discounts_total,

        'net_revenue',
          m.net_revenue,

        'cmv',
          m.cmv,

        'gross_margin_value',
          m.net_revenue - m.cmv,

        'gross_margin_pct',
          case
            when m.net_revenue > 0
            then round(
              (
                m.net_revenue
                - m.cmv
              )
              /
              m.net_revenue
              * 100,
              1
            )
            else null
          end,

        'growth_pct',
          case
            when m.prev_revenue > 0
            then round(
              (
                m.revenue
                - m.prev_revenue
              )
              /
              m.prev_revenue
              * 100,
              1
            )
            else null
          end
      )
      order by m.month_start
    ),
    '[]'::jsonb
  )
  into v_monthly

  from (
    select
      mm.*,
      lag(mm.revenue)
      over (
        order by mm.month_start
      ) as prev_revenue

    from (
      select
        date_trunc(
          'month',
          ps.sale_date
        )::date as month_start,

        sum(ps.total_amount) as revenue,

        count(*) as orders,

        round(
          avg(ps.total_amount),
          2
        ) as avg_ticket,

        coalesce(
          sum(u.units),
          0
        ) as units,

        count(
          distinct ps.client_id
        ) as unique_clients,

        count(
          distinct ps.client_id
        )
        filter (
          where date_trunc(
            'month',
            f.first_date
          )
          =
          date_trunc(
            'month',
            ps.sale_date
          )
        ) as new_clients,

        count(
          distinct ps.client_id
        )
        filter (
          where date_trunc(
            'month',
            f.first_date
          )
          <
          date_trunc(
            'month',
            ps.sale_date
          )
        ) as returning_clients,

        sum(ps.total_amount)
        filter (
          where date_trunc(
            'month',
            f.first_date
          )
          =
          date_trunc(
            'month',
            ps.sale_date
          )
        ) as new_clients_revenue,

        sum(ps.total_amount)
        filter (
          where date_trunc(
            'month',
            f.first_date
          )
          <
          date_trunc(
            'month',
            ps.sale_date
          )
        ) as returning_clients_revenue,

        count(*)
        filter (
          where date_trunc(
            'month',
            f.first_date
          )
          =
          date_trunc(
            'month',
            ps.sale_date
          )
        ) as new_clients_orders,

        count(*)
        filter (
          where date_trunc(
            'month',
            f.first_date
          )
          <
          date_trunc(
            'month',
            ps.sale_date
          )
        ) as returning_clients_orders,

        coalesce(
          sum(ps.shipping_value),
          0
        ) as shipping_total,

        coalesce(
          sum(ps.insurance_value),
          0
        ) as insurance_total,

        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'pix'
          ),
          0
        ) as pix_revenue,

        count(*)
        filter (
          where ps.payment_type = 'pix'
        ) as pix_orders,

        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'credit_card'
          ),
          0
        ) as card_revenue,

        count(*)
        filter (
          where ps.payment_type = 'credit_card'
        ) as card_orders,

        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'cash'
          ),
          0
        ) as cash_revenue,

        count(*)
        filter (
          where ps.payment_type = 'cash'
        ) as cash_orders,

        coalesce(
          sum(so.discount),
          0
        ) as discounts_total,

        coalesce(
          sum(
            so.subtotal
            - coalesce(
                so.discount,
                0
              )
          ),
          0
        ) as net_revenue,

        coalesce(
          sum(oc.cmv),
          0
        ) as cmv

      from orders.v_paid_sales ps

      join orders.sale_orders so
        on so.id = ps.sale_order_id

      left join (
        select
          sale_order_id,
          sum(quantity) as units
        from orders.sale_order_items
        group by sale_order_id
      ) u
        on u.sale_order_id = ps.sale_order_id

      left join (
        select
          soi.sale_order_id,
          sum(
            soi.quantity
            * coalesce(
                p.cost_price,
                0
              )
          ) as cmv
        from orders.sale_order_items soi
        left join catalog.products p
          on p.id = soi.product_id
        group by soi.sale_order_id
      ) oc
        on oc.sale_order_id = ps.sale_order_id

      join (
        select
          client_id,
          min(sale_date) as first_date
        from orders.v_paid_sales
        group by client_id
      ) f
        on f.client_id = ps.client_id

      group by
        date_trunc(
          'month',
          ps.sale_date
        )::date
    ) mm
  ) m;


  -- ===========================================================================
  -- VENDAS POR UF
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'uf',
          x.uf,
        'revenue',
          x.revenue,
        'orders',
          x.orders,
        'clients',
          x.clients,
        'avg_ticket',
          x.avg_ticket
      )
      order by x.revenue desc
    ),
    '[]'::jsonb
  )
  into v_geo_state

  from (
    select
      coalesce(
        nullif(
          trim(c.delivery_state),
          ''
        ),
        c.main_state
      ) as uf,

      sum(ps.total_amount) as revenue,

      count(*) as orders,

      count(
        distinct ps.client_id
      ) as clients,

      round(
        avg(ps.total_amount),
        2
      ) as avg_ticket

    from orders.v_paid_sales ps

    join contacts.clients c
      on c.id = ps.client_id

    where
      (
        v_start_date is null
        or ps.sale_date >= v_start_date
      )
      and
      (
        v_end_date is null
        or ps.sale_date <= v_end_date
      )

    group by 1
  ) x;


  -- ===========================================================================
  -- VENDAS POR CIDADE
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'city',
          x.city,
        'uf',
          x.uf,
        'revenue',
          x.revenue,
        'orders',
          x.orders,
        'clients',
          x.clients,
        'avg_ticket',
          x.avg_ticket
      )
      order by x.revenue desc
    ),
    '[]'::jsonb
  )
  into v_geo_city

  from (
    select
      coalesce(
        nullif(
          trim(c.delivery_city),
          ''
        ),
        c.main_city
      ) as city,

      coalesce(
        nullif(
          trim(c.delivery_state),
          ''
        ),
        c.main_state
      ) as uf,

      sum(ps.total_amount) as revenue,

      count(*) as orders,

      count(
        distinct ps.client_id
      ) as clients,

      round(
        avg(ps.total_amount),
        2
      ) as avg_ticket

    from orders.v_paid_sales ps

    join contacts.clients c
      on c.id = ps.client_id

    where
      (
        v_start_date is null
        or ps.sale_date >= v_start_date
      )
      and
      (
        v_end_date is null
        or ps.sale_date <= v_end_date
      )

    group by
      1,
      2

    order by
      sum(ps.total_amount) desc

    limit 20
  ) x;


  -- ===========================================================================
  -- LOGÍSTICA
  -- ===========================================================================

  select jsonb_build_object(

    'shipped_orders',
      count(*)
      filter (
        where t.shipped_at is not null
      ),

    'delivered_orders',
      count(*)
      filter (
        where t.delivered_at is not null
          and t.shipped_at is not null
      ),

    'avg_delivery_days',
      round(
        (
          avg(
            extract(
              epoch from
              t.delivered_at - t.shipped_at
            ) / 86400.0
          )
          filter (
            where t.delivered_at is not null
              and t.shipped_at is not null
          )
        )::numeric,
        1
      ),

    'by_state',
      coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'uf',
                y.uf,
              'delivered_orders',
                y.delivered_orders,
              'avg_delivery_days',
                y.avg_days
            )
            order by y.avg_days
          )

          from (
            select
              coalesce(
                nullif(
                  trim(c.delivery_state),
                  ''
                ),
                c.main_state
              ) as uf,

              count(*) as delivered_orders,

              round(
                avg(
                  extract(
                    epoch from
                    t2.delivered_at
                    - t2.shipped_at
                  ) / 86400.0
                )::numeric,
                1
              ) as avg_days

            from orders.sale_order_tracking t2

            join orders.sale_orders so
              on so.id = t2.sale_order_id

            join contacts.clients c
              on c.id = so.client_id

            where
              t2.delivered_at is not null
              and t2.shipped_at is not null
              and (
                v_start_date is null
                or so.created_at::date >= v_start_date
              )
              and (
                v_end_date is null
                or so.created_at::date <= v_end_date
              )

            group by 1
          ) y
        ),
        '[]'::jsonb
      )
  )
  into v_logistics

  from orders.sale_order_tracking t

  join orders.sale_orders so
    on so.id = t.sale_order_id

  where
    (
      v_start_date is null
      or so.created_at::date >= v_start_date
    )
    and
    (
      v_end_date is null
      or so.created_at::date <= v_end_date
    );


  -- ===========================================================================
  -- PAGAMENTOS
  -- ===========================================================================

  select jsonb_build_object(

    'total_transactions',
      count(*),

    'paid',
      count(*)
      filter (
        where p.status = 'paid'
      ),

    'pending',
      count(*)
      filter (
        where p.status = 'pending'
      ),

    'refunded',
      count(*)
      filter (
        where p.status = 'refunded'
      ),

    'disputed',
      count(*)
      filter (
        where p.status = 'disputed'
      ),

    'pix_orders',
      count(*)
      filter (
        where p.status = 'paid'
          and p.payment_type = 'pix'
      ),

    'pix_revenue',
      coalesce(
        sum(p.total_amount)
        filter (
          where p.status = 'paid'
            and p.payment_type = 'pix'
        ),
        0
      ),

    'card_orders',
      count(*)
      filter (
        where p.status = 'paid'
          and p.payment_type = 'credit_card'
      ),

    'card_revenue',
      coalesce(
        sum(p.total_amount)
        filter (
          where p.status = 'paid'
            and p.payment_type = 'credit_card'
        ),
        0
      ),

    'cash_orders',
      count(*)
      filter (
        where p.status = 'paid'
          and p.payment_type = 'cash'
      ),

    'cash_revenue',
      coalesce(
        sum(p.total_amount)
        filter (
          where p.status = 'paid'
            and p.payment_type = 'cash'
        ),
        0
      ),

    'chargeback_rate_pct',
      round(
        count(*)
        filter (
          where p.status = 'disputed'
        )::numeric
        /
        nullif(count(*), 0)
        * 100,
        2
      ),

    'refund_rate_pct',
      round(
        count(*)
        filter (
          where p.status = 'refunded'
        )::numeric
        /
        nullif(count(*), 0)
        * 100,
        2
      )
  )
  into v_payments

  from orders.abacatepay_payments p

  join orders.sale_orders so
    on so.id = p.sale_order_id

  where
    (
      v_start_date is null
      or so.created_at::date >= v_start_date
    )
    and
    (
      v_end_date is null
      or so.created_at::date <= v_end_date
    );


  -- ===========================================================================
  -- CRM
  -- ===========================================================================

  select jsonb_build_object(

    'clients_with_purchase',
      count(*),

    'repeat_clients',
      count(*)
      filter (
        where c.orders >= 2
      ),

    'repurchase_rate_pct',
      case
        when count(*) > 0
        then round(
          count(*)
          filter (
            where c.orders >= 2
          )::numeric
          /
          count(*)
          * 100,
          1
        )
        else null
      end,

    'purchase_frequency',
      case
        when count(*) > 0
        then round(
          sum(c.orders)::numeric
          /
          count(*),
          2
        )
        else null
      end,

    'avg_ltv',
      case
        when count(*) > 0
        then round(
          sum(c.revenue)
          /
          count(*),
          2
        )
        else null
      end,

    'avg_days_between_purchases',
      (
        select round(
          avg(d.days_between)::numeric,
          1
        )

        from (
          select
            extract(
              epoch from
              sold_at
              -
              lag(sold_at)
              over (
                partition by client_id
                order by sold_at
              )
            ) / 86400.0 as days_between

          from orders.v_paid_sales

          where
            (
              v_start_date is null
              or sale_date >= v_start_date
            )
            and
            (
              v_end_date is null
              or sale_date <= v_end_date
            )
        ) d

        where d.days_between is not null
      )
  )
  into v_crm

  from (
    select
      client_id,
      count(*) as orders,
      sum(total_amount) as revenue

    from orders.v_paid_sales

    where
      (
        v_start_date is null
        or sale_date >= v_start_date
      )
      and
      (
        v_end_date is null
        or sale_date <= v_end_date
      )

    group by client_id
  ) c;


  -- ===========================================================================
  -- ESTOQUE
  -- ===========================================================================

  select jsonb_build_object(

    'products_in_stock',
      (
        select count(*)
        from inventory.stock_balances
        where quantity > 0
      ),

    'total_units',
      (
        select coalesce(
          round(sum(quantity)),
          0
        )
        from inventory.stock_balances
      ),

    'below_minimum',
      (
        select count(*)

        from catalog.products p

        left join inventory.stock_balances sb
          on sb.product_id = p.id

        where
          p.is_active
          and not p.is_deleted
          and not p.is_service
          and p.minimum_stock > 0
          and coalesce(sb.quantity, 0) < p.minimum_stock
      ),

    'out_of_stock_selling',
      (
        select count(
          distinct soi.product_id
        )

        from orders.sale_order_items soi

        join orders.v_paid_sales ps
          on ps.sale_order_id = soi.sale_order_id

        left join inventory.stock_balances sb
          on sb.product_id = soi.product_id

        where
          ps.sale_date >= current_date - 30
          and coalesce(sb.quantity, 0) <= 0
      ),

    'critical',
      coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'product_id',
                x.product_id,
              'name',
                x.name,
              'brand',
                x.brand,
              'stock',
                x.stock,
              'minimum_stock',
                x.minimum_stock,
              'units_30d',
                x.units_30d,
              'daily_avg',
                x.daily_avg,
              'coverage_days',
                x.coverage_days
            )
            order by
              x.coverage_days asc nulls last,
              x.units_30d desc
          )

          from (
            select
              p.id as product_id,

              coalesce(
                p.public_name,
                p.short_name,
                p.name
              ) as name,

              b.name as brand,

              coalesce(
                sb.quantity,
                0
              ) as stock,

              coalesce(
                p.minimum_stock,
                0
              ) as minimum_stock,

              s.units_30d,

              round(
                s.units_30d / 30.0,
                2
              ) as daily_avg,

              case
                when s.units_30d > 0
                then round(
                  coalesce(sb.quantity, 0)
                  /
                  (
                    s.units_30d / 30.0
                  ),
                  0
                )
                else null
              end as coverage_days

            from catalog.products p

            join (
              select
                soi.product_id,
                sum(soi.quantity) as units_30d

              from orders.sale_order_items soi

              join orders.v_paid_sales ps
                on ps.sale_order_id = soi.sale_order_id

              where
                ps.sale_date >= current_date - 30

              group by soi.product_id
            ) s
              on s.product_id = p.id

            left join inventory.stock_balances sb
              on sb.product_id = p.id

            left join catalog.brands b
              on b.id = p.brand_id

            where
              p.is_active
              and not p.is_deleted
              and not p.is_service

            order by
              case
                when s.units_30d > 0
                then
                  coalesce(sb.quantity, 0)
                  /
                  (
                    s.units_30d / 30.0
                  )
                else null
              end asc nulls last,
              s.units_30d desc

            limit 12
          ) x
        ),
        '[]'::jsonb
      )
  )
  into v_stock;


  -- ===========================================================================
  -- RETORNO
  -- ===========================================================================

  return jsonb_build_object(
    'generated_at',
      now(),

    'period',
      jsonb_build_object(
        'start_date',
          v_start_date,
        'end_date',
          v_end_date
      ),

    'totals',
      v_totals,

    'monthly_series',
      v_monthly,

    'geo',
      jsonb_build_object(
        'by_state',
          v_geo_state,
        'by_city',
          v_geo_city
      ),

    'logistics',
      v_logistics,

    'payments_quality',
      v_payments,

    'crm',
      v_crm,

    'stock',
      v_stock
  );

end;
$$;


--
-- Name: 1get_sales_scoreboard(date); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders."1get_sales_scoreboard"(p_reference_date date DEFAULT CURRENT_DATE) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'orders', 'contacts', 'catalog', 'inventory'
    AS $$
declare
  v_cur_start date;
  v_next_start date;
  v_prev_start date;
  v_prev_end date;
  v_day int;
  v_days_in_month int;
  v_prev_same_day_end date;

  v_current jsonb;
  v_previous jsonb;
  v_prev_same_day jsonb;
  v_monthly_goal jsonb;
  v_records jsonb;
  v_daily_current jsonb;
  v_daily_previous jsonb;
  v_top_products jsonb;
  v_top_clients jsonb;

  v_streak int;
  v_streak_anchor date;

  v_cur_revenue numeric;
  v_prev_revenue numeric;
  v_prev_sd_revenue numeric;

  v_cur_orders int;
  v_prev_sd_orders int;
begin

  p_reference_date :=
    coalesce(
      p_reference_date,
      current_date
    );

  v_cur_start :=
    date_trunc(
      'month',
      p_reference_date
    )::date;

  v_next_start :=
    (
      date_trunc(
        'month',
        p_reference_date
      )
      + interval '1 month'
    )::date;

  v_prev_start :=
    (
      date_trunc(
        'month',
        p_reference_date
      )
      - interval '1 month'
    )::date;

  v_prev_end :=
    v_cur_start - 1;

  v_day :=
    extract(
      day from p_reference_date
    )::int;

  v_days_in_month :=
    extract(
      day from (
        v_next_start - 1
      )
    )::int;

  v_prev_same_day_end :=
    least(
      v_prev_start + (v_day - 1),
      v_prev_end
    );


  -- ===========================================================================
  -- MÊS ATUAL
  -- ===========================================================================

  select
    jsonb_build_object(

      'revenue',
        coalesce(
          sum(ps.total_amount),
          0
        ),

      'orders',
        count(*),

      'avg_ticket',
        coalesce(
          round(
            avg(ps.total_amount),
            2
          ),
          0
        ),

      'units',
        coalesce(
          sum(su.units),
          0
        ),

      'unique_clients',
        count(
          distinct ps.client_id
        ),

      'new_clients',
        count(
          distinct ps.client_id
        )
        filter (
          where fp.first_date >= v_cur_start
        ),

      'shipping_total',
        coalesce(
          sum(ps.shipping_value),
          0
        ),

      'insurance_total',
        coalesce(
          sum(ps.insurance_value),
          0
        ),

      'pix_revenue',
        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'pix'
          ),
          0
        ),

      'pix_orders',
        count(*)
        filter (
          where ps.payment_type = 'pix'
        ),

      'card_revenue',
        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'credit_card'
          ),
          0
        ),

      'card_orders',
        count(*)
        filter (
          where ps.payment_type = 'credit_card'
        ),

      'cash_revenue',
        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'cash'
          ),
          0
        ),

      'cash_orders',
        count(*)
        filter (
          where ps.payment_type = 'cash'
        )
    ),

    coalesce(
      sum(ps.total_amount),
      0
    ),

    count(*)

  into
    v_current,
    v_cur_revenue,
    v_cur_orders

  from orders.v_paid_sales ps

  left join (
    select
      sale_order_id,
      sum(quantity) as units

    from orders.sale_order_items

    group by sale_order_id
  ) su
    on su.sale_order_id = ps.sale_order_id

  left join (
    select
      client_id,
      min(sale_date) as first_date

    from orders.v_paid_sales

    group by client_id
  ) fp
    on fp.client_id = ps.client_id

  where
    ps.sale_date >= v_cur_start
    and ps.sale_date < v_next_start;


  -- ===========================================================================
  -- META MENSAL
  -- ===========================================================================

  select jsonb_build_object(
    'id',
      mg.id,

    'goal_month',
      mg.goal_month,

    'revenue_goal',
      mg.revenue_goal,

    'orders_goal',
      mg.orders_goal,

    'notes',
      mg.notes,

    'progress_revenue_pct',
      case
        when mg.revenue_goal > 0
        then round(
          v_cur_revenue
          /
          mg.revenue_goal
          * 100,
          1
        )
        else null
      end,

    'gap_to_goal',
      case
        when mg.revenue_goal > 0
        then greatest(
          round(
            mg.revenue_goal
            -
            v_cur_revenue,
            2
          ),
          0
        )
        else null
      end,

    'goal_beaten',
      case
        when mg.revenue_goal > 0
        then
          v_cur_revenue >= mg.revenue_goal
        else false
      end,

    'daily_pace_needed_to_goal',
      case
        when mg.revenue_goal > v_cur_revenue
          and (
            v_days_in_month - v_day
          ) > 0
        then round(
          (
            mg.revenue_goal
            -
            v_cur_revenue
          )
          /
          (
            v_days_in_month
            -
            v_day
          ),
          2
        )
        else 0
      end
  )
  into v_monthly_goal

  from orders.monthly_goals mg

  where
    mg.goal_month = v_cur_start;


  -- ===========================================================================
  -- MÊS ANTERIOR FECHADO
  -- ===========================================================================

  select
    jsonb_build_object(

      'revenue',
        coalesce(
          sum(ps.total_amount),
          0
        ),

      'orders',
        count(*),

      'avg_ticket',
        coalesce(
          round(
            avg(ps.total_amount),
            2
          ),
          0
        ),

      'units',
        coalesce(
          sum(su.units),
          0
        ),

      'unique_clients',
        count(
          distinct ps.client_id
        ),

      'new_clients',
        count(
          distinct ps.client_id
        )
        filter (
          where fp.first_date >= v_prev_start
        ),

      'shipping_total',
        coalesce(
          sum(ps.shipping_value),
          0
        ),

      'insurance_total',
        coalesce(
          sum(ps.insurance_value),
          0
        ),

      'pix_revenue',
        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'pix'
          ),
          0
        ),

      'pix_orders',
        count(*)
        filter (
          where ps.payment_type = 'pix'
        ),

      'card_revenue',
        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'credit_card'
          ),
          0
        ),

      'card_orders',
        count(*)
        filter (
          where ps.payment_type = 'credit_card'
        ),

      'cash_revenue',
        coalesce(
          sum(ps.total_amount)
          filter (
            where ps.payment_type = 'cash'
          ),
          0
        ),

      'cash_orders',
        count(*)
        filter (
          where ps.payment_type = 'cash'
        )
    ),

    coalesce(
      sum(ps.total_amount),
      0
    )

  into
    v_previous,
    v_prev_revenue

  from orders.v_paid_sales ps

  left join (
    select
      sale_order_id,
      sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) su
    on su.sale_order_id = ps.sale_order_id

  left join (
    select
      client_id,
      min(sale_date) as first_date
    from orders.v_paid_sales
    group by client_id
  ) fp
    on fp.client_id = ps.client_id

  where
    ps.sale_date >= v_prev_start
    and ps.sale_date <= v_prev_end;


  -- ===========================================================================
  -- MÊS ANTERIOR ATÉ O MESMO DIA
  -- ===========================================================================

  select
    jsonb_build_object(

      'revenue',
        coalesce(
          sum(total_amount),
          0
        ),

      'orders',
        count(*),

      'pix_revenue',
        coalesce(
          sum(total_amount)
          filter (
            where payment_type = 'pix'
          ),
          0
        ),

      'pix_orders',
        count(*)
        filter (
          where payment_type = 'pix'
        ),

      'card_revenue',
        coalesce(
          sum(total_amount)
          filter (
            where payment_type = 'credit_card'
          ),
          0
        ),

      'card_orders',
        count(*)
        filter (
          where payment_type = 'credit_card'
        ),

      'cash_revenue',
        coalesce(
          sum(total_amount)
          filter (
            where payment_type = 'cash'
          ),
          0
        ),

      'cash_orders',
        count(*)
        filter (
          where payment_type = 'cash'
        )
    ),

    coalesce(
      sum(total_amount),
      0
    ),

    count(*)

  into
    v_prev_same_day,
    v_prev_sd_revenue,
    v_prev_sd_orders

  from orders.v_paid_sales

  where
    sale_date >= v_prev_start
    and sale_date <= v_prev_same_day_end;


  -- ===========================================================================
  -- RECORDES
  -- ===========================================================================

  select jsonb_build_object(

    'best_day',
      (
        select jsonb_build_object(
          'date',
            sale_date,

          'revenue',
            sum(total_amount),

          'orders',
            count(*)
        )

        from orders.v_paid_sales

        group by sale_date

        order by sum(total_amount) desc

        limit 1
      ),

    'best_month',
      (
        select jsonb_build_object(
          'month',
            to_char(
              date_trunc(
                'month',
                sale_date
              ),
              'YYYY-MM'
            ),

          'revenue',
            sum(total_amount),

          'orders',
            count(*)
        )

        from orders.v_paid_sales

        group by
          date_trunc(
            'month',
            sale_date
          )

        order by sum(total_amount) desc

        limit 1
      ),

    'largest_order',
      (
        select jsonb_build_object(
          'sale_order_id',
            ps.sale_order_id,

          'client_name',
            c.full_name,

          'revenue',
            ps.total_amount,

          'date',
            ps.sale_date,

          'payment_type',
            ps.payment_type
        )

        from orders.v_paid_sales ps

        join contacts.clients c
          on c.id = ps.client_id

        order by ps.total_amount desc

        limit 1
      )
  )
  into v_records;


  -- ===========================================================================
  -- STREAK
  -- ===========================================================================

  select case
    when exists (
      select 1
      from orders.v_paid_sales
      where sale_date = p_reference_date
    )
    then p_reference_date
    else p_reference_date - 1
  end
  into v_streak_anchor;


  select count(*)
  into v_streak

  from (
    select
      sale_date,

      row_number()
      over (
        order by sale_date desc
      ) as rn

    from (
      select distinct
        sale_date

      from orders.v_paid_sales

      where
        sale_date <= v_streak_anchor
    ) d
  ) t

  where
    t.sale_date =
    v_streak_anchor
    -
    (
      t.rn - 1
    )::int;


  -- ===========================================================================
  -- SÉRIE DIÁRIA ATUAL
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'day',
          x.day_num,

        'date',
          x.d,

        'revenue',
          x.revenue,

        'orders',
          x.orders,

        'cumulative_revenue',
          x.cumulative_revenue
      )
      order by x.d
    ),
    '[]'::jsonb
  )
  into v_daily_current

  from (
    select
      extract(
        day from gs.d
      )::int as day_num,

      gs.d,

      coalesce(
        s.revenue,
        0
      ) as revenue,

      coalesce(
        s.orders,
        0
      ) as orders,

      sum(
        coalesce(
          s.revenue,
          0
        )
      )
      over (
        order by gs.d
      ) as cumulative_revenue

    from (
      select generate_series(
        v_cur_start,
        least(
          p_reference_date,
          v_next_start - 1
        ),
        '1 day'
      )::date as d
    ) gs

    left join (
      select
        sale_date,
        sum(total_amount) as revenue,
        count(*) as orders

      from orders.v_paid_sales

      where
        sale_date >= v_cur_start
        and sale_date < v_next_start

      group by sale_date
    ) s
      on s.sale_date = gs.d
  ) x;


  -- ===========================================================================
  -- SÉRIE DIÁRIA MÊS ANTERIOR
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'day',
          x.day_num,

        'date',
          x.d,

        'revenue',
          x.revenue,

        'orders',
          x.orders,

        'cumulative_revenue',
          x.cumulative_revenue
      )
      order by x.d
    ),
    '[]'::jsonb
  )
  into v_daily_previous

  from (
    select
      extract(
        day from gs.d
      )::int as day_num,

      gs.d,

      coalesce(
        s.revenue,
        0
      ) as revenue,

      coalesce(
        s.orders,
        0
      ) as orders,

      sum(
        coalesce(
          s.revenue,
          0
        )
      )
      over (
        order by gs.d
      ) as cumulative_revenue

    from (
      select generate_series(
        v_prev_start,
        v_prev_end,
        '1 day'
      )::date as d
    ) gs

    left join (
      select
        sale_date,
        sum(total_amount) as revenue,
        count(*) as orders

      from orders.v_paid_sales

      where
        sale_date >= v_prev_start
        and sale_date <= v_prev_end

      group by sale_date
    ) s
      on s.sale_date = gs.d
  ) x;


  -- ===========================================================================
  -- TOP PRODUTOS
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_id',
          x.product_id,

        'name',
          x.name,

        'brand',
          x.brand,

        'image_url',
          x.image_url,

        'units',
          x.units,

        'revenue',
          x.revenue
      )
      order by x.revenue desc
    ),
    '[]'::jsonb
  )
  into v_top_products

  from (
    select
      pr.id as product_id,

      coalesce(
        pr.public_name,
        pr.short_name,
        pr.name
      ) as name,

      b.name as brand,

      pr.image_url,

      sum(
        soi.quantity
      ) as units,

      sum(
        soi.total_amount
      ) as revenue

    from orders.v_paid_sales ps

    join orders.sale_order_items soi
      on soi.sale_order_id = ps.sale_order_id

    join catalog.products pr
      on pr.id = soi.product_id

    left join catalog.brands b
      on b.id = pr.brand_id

    where
      ps.sale_date >= v_cur_start
      and ps.sale_date < v_next_start

    group by
      pr.id,
      coalesce(
        pr.public_name,
        pr.short_name,
        pr.name
      ),
      b.name,
      pr.image_url

    order by
      sum(soi.total_amount) desc

    limit 5
  ) x;


  -- ===========================================================================
  -- TOP CLIENTES
  -- ===========================================================================

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'client_id',
          x.client_id,

        'client_name',
          x.full_name,

        'orders',
          x.orders,

        'revenue',
          x.revenue
      )
      order by x.revenue desc
    ),
    '[]'::jsonb
  )
  into v_top_clients

  from (
    select
      ps.client_id,

      c.full_name,

      count(*) as orders,

      sum(
        ps.total_amount
      ) as revenue

    from orders.v_paid_sales ps

    join contacts.clients c
      on c.id = ps.client_id

    where
      ps.sale_date >= v_cur_start
      and ps.sale_date < v_next_start

    group by
      ps.client_id,
      c.full_name

    order by
      sum(ps.total_amount) desc

    limit 5
  ) x;


  -- ===========================================================================
  -- RETORNO
  -- ===========================================================================

  return jsonb_build_object(

    'reference',
      jsonb_build_object(
        'date',
          p_reference_date,

        'day_of_month',
          v_day,

        'days_in_month',
          v_days_in_month,

        'days_remaining',
          v_days_in_month - v_day,

        'current_month',
          to_char(
            v_cur_start,
            'YYYY-MM'
          ),

        'previous_month',
          to_char(
            v_prev_start,
            'YYYY-MM'
          )
      ),

    'monthly_goal',
      v_monthly_goal,

    'current_month',
      v_current,

    'previous_month',
      v_previous,

    'previous_month_same_day',
      v_prev_same_day,

    'comparison',
      jsonb_build_object(

        'same_day_revenue_change_pct',
          case
            when v_prev_sd_revenue > 0
            then round(
              (
                v_cur_revenue
                -
                v_prev_sd_revenue
              )
              /
              v_prev_sd_revenue
              * 100,
              1
            )
            else null
          end,

        'same_day_orders_change_pct',
          case
            when v_prev_sd_orders > 0
            then round(
              (
                v_cur_orders
                -
                v_prev_sd_orders
              )::numeric
              /
              v_prev_sd_orders
              * 100,
              1
            )
            else null
          end,

        'full_month_revenue_change_pct',
          case
            when v_prev_revenue > 0
            then round(
              (
                v_cur_revenue
                -
                v_prev_revenue
              )
              /
              v_prev_revenue
              * 100,
              1
            )
            else null
          end,

        'gap_to_beat_previous_month',
          round(
            v_prev_revenue
            -
            v_cur_revenue,
            2
          ),

        'previous_month_beaten',
          v_cur_revenue >
          v_prev_revenue
          and
          v_prev_revenue > 0,

        'pct_of_previous_month',
          case
            when v_prev_revenue > 0
            then round(
              v_cur_revenue
              /
              v_prev_revenue
              * 100,
              1
            )
            else null
          end
      ),

    'projection',
      jsonb_build_object(

        'run_rate_revenue',
          case
            when v_day > 0
            then round(
              v_cur_revenue
              /
              v_day
              *
              v_days_in_month,
              2
            )
            else 0
          end,

        'daily_pace_needed_to_beat_previous',
          case
            when
              (
                v_days_in_month
                -
                v_day
              ) > 0
              and
              v_prev_revenue >
              v_cur_revenue

            then round(
              (
                v_prev_revenue
                -
                v_cur_revenue
              )
              /
              (
                v_days_in_month
                -
                v_day
              ),
              2
            )

            else 0
          end
      ),

    'records',
      v_records,

    'streak_days',
      coalesce(
        v_streak,
        0
      ),

    'daily_series',
      jsonb_build_object(
        'current',
          v_daily_current,

        'previous',
          v_daily_previous
      ),

    'top_products',
      v_top_products,

    'top_clients',
      v_top_clients
  );

end;
$$;


--
-- Name: api_list_replenishment_reminders(date, integer); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.api_list_replenishment_reminders(p_reference_date date DEFAULT CURRENT_DATE, p_range_days integer DEFAULT 0) RETURNS TABLE(nome_completo text, nome_produto text, telefone_cliente text, data_reposicao date)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with latest_purchase as (
    select distinct on (so.client_id, soi.product_id)
      so.client_id,
      soi.product_id,
      so.order_date as purchase_date,
      pr.interval_days,
      pr.reminder_lead_days
    from orders.sale_orders so
    join orders.sale_order_items soi
      on soi.sale_order_id = so.id
    join catalog.product_replenishment pr
      on pr.product_id = soi.product_id
     and pr.is_recurring = true
    where so.status in ('fulfilled', 'em_transito', 'paid')
      and so.client_id is not null
      and soi.product_id is not null
    order by so.client_id, soi.product_id, so.order_date desc, so.id desc
  )
  select
    c.full_name as nome_completo,
    p.name as nome_produto,
    c.phone as telefone_cliente,
    (lp.purchase_date + lp.interval_days)::date as data_reposicao
  from latest_purchase lp
  join contacts.clients c
    on c.id = lp.client_id
  join catalog.products p
    on p.id = lp.product_id
  where (
    lp.purchase_date
    + lp.interval_days
    - lp.reminder_lead_days
  )::date between p_reference_date and (p_reference_date + greatest(p_range_days, 0))
  order by
    (lp.purchase_date + lp.interval_days - lp.reminder_lead_days)::date,
    c.full_name,
    p.name;
$$;


--
-- Name: apply_melhor_envio_tracking_sync(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.apply_melhor_envio_tracking_sync(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
declare
  v_key text;
  v_item jsonb;

  v_tracking_id bigint;
  v_sale_order_id bigint;

  v_old_tracking_status text;
  v_new_tracking_status text;
  v_new_sale_order_status text;

  v_checked integer := 0;
  v_tracking_updated integer := 0;
  v_sale_orders_updated integer := 0;
  v_delivered integer := 0;
  v_posted integer := 0;
  v_cancelled integer := 0;
  v_not_found integer := 0;
begin
  for v_key, v_item in
    select key, value
    from jsonb_each(p_payload)
  loop
    v_checked := v_checked + 1;
    v_new_tracking_status := v_item ->> 'status';

    select
      sot.id,
      sot.sale_order_id,
      sot.status
    into
      v_tracking_id,
      v_sale_order_id,
      v_old_tracking_status
    from orders.sale_order_tracking sot
    where sot.melhor_envio_order_id = coalesce(v_item ->> 'id', v_key)
    order by sot.created_at desc
    limit 1;

    if v_tracking_id is null then
      v_not_found := v_not_found + 1;
      continue;
    end if;

    update orders.sale_order_tracking
    set
      status = coalesce(v_new_tracking_status, status),
      tracking_code = coalesce(v_item ->> 'tracking', tracking_code),
      melhor_envio_protocol = coalesce(v_item ->> 'protocol', melhor_envio_protocol),
      melhor_envio_self_tracking = coalesce(v_item ->> 'melhorenvio_tracking', melhor_envio_self_tracking),
      shipped_at = case
        when nullif(v_item ->> 'posted_at', '') is not null
          then (v_item ->> 'posted_at')::timestamp at time zone 'America/Sao_Paulo'
        else shipped_at
      end,
      delivered_at = case
        when nullif(v_item ->> 'delivered_at', '') is not null
          then (v_item ->> 'delivered_at')::timestamp at time zone 'America/Sao_Paulo'
        else delivered_at
      end,
      occurrence_at = now(),
      raw_response = jsonb_set(
        coalesce(raw_response, '{}'::jsonb),
        '{latest_tracking_sync}',
        v_item,
        true
      )
    where id = v_tracking_id;

    v_tracking_updated := v_tracking_updated + 1;

    v_new_sale_order_status := case
      when v_new_tracking_status in ('posted', 'received') then 'em_transito'
      when v_new_tracking_status = 'delivered' then 'fulfilled'
      when v_new_tracking_status = 'cancelled' then 'cancelled'
      else null
    end;

    if v_new_tracking_status = 'delivered' then
      v_delivered := v_delivered + 1;
    elsif v_new_tracking_status in ('posted', 'received') then
      v_posted := v_posted + 1;
    elsif v_new_tracking_status = 'cancelled' then
      v_cancelled := v_cancelled + 1;
    end if;

    if v_new_sale_order_status is not null then
      update orders.sale_orders
      set
        status = v_new_sale_order_status,
        updated_at = now()
      where id = v_sale_order_id
        and status is distinct from v_new_sale_order_status;

      if found then
        v_sale_orders_updated := v_sale_orders_updated + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'checked', v_checked,
    'tracking_updated', v_tracking_updated,
    'sale_orders_updated', v_sale_orders_updated,
    'delivered', v_delivered,
    'posted_or_received', v_posted,
    'cancelled', v_cancelled,
    'not_found', v_not_found
  );
end;
$$;


--
-- Name: comprou_ultimos_2_meses(text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.comprou_ultimos_2_meses(p_telefone text) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select case when exists (
    select 1
    from orders.sale_orders so
    join contacts.clients c on c.id = so.client_id
    where contacts.normalizar_telefone(c.phone) = contacts.normalizar_telefone(p_telefone)
      and so.status in ('confirmed', 'paid', 'em_transito', 'fulfilled')
      and so.order_date >= (current_date - interval '2 months')::date
  ) then 'sim' else 'não' end;
$$;


--
-- Name: purchase_orders; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.purchase_orders (
    id bigint NOT NULL,
    supplier_id bigint NOT NULL,
    order_date date DEFAULT CURRENT_DATE NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_purchase_orders_status CHECK ((status = ANY (ARRAY['draft'::text, 'confirmed'::text, 'received'::text, 'cancelled'::text])))
);


--
-- Name: create_purchase_order(bigint, date, text, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.create_purchase_order(p_supplier_id bigint, p_order_date date DEFAULT CURRENT_DATE, p_status text DEFAULT 'pending'::text, p_notes text DEFAULT NULL::text) RETURNS orders.purchase_orders
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
DECLARE
  v_purchase_order orders.purchase_orders;
BEGIN
  IF p_supplier_id IS NULL THEN
    RAISE EXCEPTION 'supplier_id é obrigatório';
  END IF;

  IF p_status IS NULL OR btrim(p_status) = '' THEN
    RAISE EXCEPTION 'status é obrigatório';
  END IF;

  INSERT INTO orders.purchase_orders (
    supplier_id,
    order_date,
    status,
    notes,
    created_at,
    updated_at
  )
  VALUES (
    p_supplier_id,
    COALESCE(p_order_date, CURRENT_DATE),
    p_status,
    p_notes,
    now(),
    now()
  )
  RETURNING * INTO v_purchase_order;

  RETURN v_purchase_order;
END;
$$;


--
-- Name: sale_orders; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.sale_orders (
    id bigint NOT NULL,
    client_id bigint NOT NULL,
    seller_id bigint,
    order_date date DEFAULT CURRENT_DATE NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    total_cost numeric(14,2) DEFAULT 0,
    subtotal numeric(14,2) DEFAULT 0,
    discount numeric(14,2) DEFAULT 0,
    total_amount numeric(14,2) DEFAULT 0,
    total_profit numeric(14,2) DEFAULT 0,
    margin_percent numeric(8,2) DEFAULT 0,
    shipping_value numeric DEFAULT 0,
    payment_fee_value numeric DEFAULT 0,
    coupon_code text,
    coupon_discount_kind text,
    coupon_discount_value numeric DEFAULT 0,
    coupon_discount_amount numeric DEFAULT 0,
    CONSTRAINT chk_sale_orders_status CHECK ((status = ANY (ARRAY['draft'::text, 'orcamento'::text, 'confirmed'::text, 'paid'::text, 'em_transito'::text, 'fulfilled'::text, 'cancelled'::text]))),
    CONSTRAINT sale_orders_coupon_discount_kind_check CHECK (((coupon_discount_kind IS NULL) OR (coupon_discount_kind = ANY (ARRAY['PERCENTAGE'::text, 'FIXED'::text]))))
);


--
-- Name: create_sale_order(bigint, bigint, date, text, text, numeric, numeric, numeric, numeric, numeric, numeric); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.create_sale_order(p_client_id bigint, p_seller_id bigint DEFAULT NULL::bigint, p_order_date date DEFAULT CURRENT_DATE, p_status text DEFAULT 'pending'::text, p_notes text DEFAULT NULL::text, p_total_cost numeric DEFAULT 0, p_subtotal numeric DEFAULT 0, p_discount numeric DEFAULT 0, p_total_amount numeric DEFAULT 0, p_total_profit numeric DEFAULT 0, p_margin_percent numeric DEFAULT 0) RETURNS orders.sale_orders
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
DECLARE
  v_sale_order orders.sale_orders;
BEGIN
  INSERT INTO orders.sale_orders (
    client_id,
    seller_id,
    order_date,
    status,
    notes,
    created_at,
    updated_at,
    total_cost,
    subtotal,
    discount,
    total_amount,
    total_profit,
    margin_percent
  )
  VALUES (
    p_client_id,
    p_seller_id,
    COALESCE(p_order_date, CURRENT_DATE),
    p_status,
    p_notes,
    now(),
    now(),
    COALESCE(p_total_cost, 0),
    COALESCE(p_subtotal, 0),
    COALESCE(p_discount, 0),
    COALESCE(p_total_amount, 0),
    COALESCE(p_total_profit, 0),
    COALESCE(p_margin_percent, 0)
  )
  RETURNING * INTO v_sale_order;

  RETURN v_sale_order;
END;
$$;


--
-- Name: sale_order_items; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.sale_order_items (
    id bigint NOT NULL,
    sale_order_id bigint NOT NULL,
    product_id bigint NOT NULL,
    quantity numeric(14,3) NOT NULL,
    unit_price numeric(14,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    unit_cost numeric(14,2) DEFAULT 0,
    seller_id bigint,
    margin_value numeric(14,2) DEFAULT 0,
    total_cost numeric(14,2) DEFAULT 0,
    subtotal numeric(14,2) DEFAULT 0,
    discount numeric(14,2) DEFAULT 0,
    total_amount numeric(14,2) DEFAULT 0,
    total_profit numeric(14,2) DEFAULT 0,
    margin_percent numeric(8,2) DEFAULT 0,
    total_price numeric(14,2) GENERATED ALWAYS AS ((quantity * unit_price)) STORED,
    CONSTRAINT chk_sale_order_items_discount CHECK ((COALESCE(discount, (0)::numeric) >= (0)::numeric)),
    CONSTRAINT chk_sale_order_items_unit_cost CHECK ((COALESCE(unit_cost, (0)::numeric) >= (0)::numeric)),
    CONSTRAINT chk_sale_price CHECK ((unit_price >= (0)::numeric)),
    CONSTRAINT chk_sale_qty CHECK ((quantity > (0)::numeric))
);


--
-- Name: create_sale_order_item(bigint, bigint, numeric, numeric, numeric, bigint, numeric, numeric, numeric, numeric, numeric, numeric, numeric); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.create_sale_order_item(p_sale_order_id bigint, p_product_id bigint, p_quantity numeric, p_unit_price numeric, p_unit_cost numeric DEFAULT 0, p_seller_id bigint DEFAULT NULL::bigint, p_margin_value numeric DEFAULT 0, p_total_cost numeric DEFAULT 0, p_subtotal numeric DEFAULT 0, p_discount numeric DEFAULT 0, p_total_amount numeric DEFAULT 0, p_total_profit numeric DEFAULT 0, p_margin_percent numeric DEFAULT 0) RETURNS orders.sale_order_items
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
DECLARE
  v_sale_order_item orders.sale_order_items;
BEGIN
  IF p_sale_order_id IS NULL THEN
    RAISE EXCEPTION 'sale_order_id é obrigatório';
  END IF;

  IF p_product_id IS NULL THEN
    RAISE EXCEPTION 'product_id é obrigatório';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'quantity deve ser maior que zero';
  END IF;

  IF p_unit_price IS NULL OR p_unit_price < 0 THEN
    RAISE EXCEPTION 'unit_price deve ser maior ou igual a zero';
  END IF;

  INSERT INTO orders.sale_order_items (
    sale_order_id,
    product_id,
    quantity,
    unit_price,
    created_at,
    unit_cost,
    seller_id,
    margin_value,
    total_cost,
    subtotal,
    discount,
    total_amount,
    total_profit,
    margin_percent
  )
  VALUES (
    p_sale_order_id,
    p_product_id,
    p_quantity,
    p_unit_price,
    now(),
    COALESCE(p_unit_cost, 0),
    p_seller_id,
    COALESCE(p_margin_value, 0),
    COALESCE(p_total_cost, 0),
    COALESCE(p_subtotal, 0),
    COALESCE(p_discount, 0),
    COALESCE(p_total_amount, 0),
    COALESCE(p_total_profit, 0),
    COALESCE(p_margin_percent, 0)
  )
  RETURNING * INTO v_sale_order_item;

  RETURN v_sale_order_item;
END;
$$;


--
-- Name: get_client_active_order_status_by_phone(text, text[]); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_client_active_order_status_by_phone(p_phone text, p_active_statuses text[] DEFAULT ARRAY['confirmed'::text, 'paid'::text, 'em_transito'::text]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'contacts', 'catalog', 'public'
    AS $$
DECLARE
  v_input_digits text;
  v_phone_variants text[];
  v_client record;
  v_order record;
  v_tracking record;
  v_effective_status text;
  v_bot_route text;
  v_bot_status text;
  v_message text;
BEGIN
  /*
    Normaliza telefone recebido do WhatsApp.
  */
  v_input_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');

  IF v_input_digits IS NULL OR length(v_input_digits) < 8 THEN
    RETURN jsonb_build_object(
      'success', false,
      'has_client', false,
      'has_active_order', false,
      'bot_route', 'NEW_ATTENDANCE',
      'bot_status', 'INVALID_PHONE',
      'message', 'Não consegui identificar seu telefone. Vamos iniciar um novo atendimento.'
    );
  END IF;

  /*
    Gera variações:
    - com 55
    - sem 55
    - com nono dígito
    - sem nono dígito
  */
  WITH variants AS (
    SELECT v_input_digits AS phone

    UNION
    SELECT regexp_replace(v_input_digits, '^55', '')
    WHERE v_input_digits LIKE '55%'

    UNION
    SELECT '55' || v_input_digits
    WHERE v_input_digits NOT LIKE '55%'

    UNION
    SELECT substring(v_input_digits from 1 for 2) || substring(v_input_digits from 4)
    WHERE length(v_input_digits) = 11
      AND substring(v_input_digits from 3 for 1) = '9'

    UNION
    SELECT '55' || substring(v_input_digits from 3 for 2) || substring(v_input_digits from 6)
    WHERE length(v_input_digits) = 13
      AND v_input_digits LIKE '55%'
      AND substring(v_input_digits from 5 for 1) = '9'

    UNION
    SELECT substring(v_input_digits from 3 for 2) || substring(v_input_digits from 6)
    WHERE length(v_input_digits) = 13
      AND v_input_digits LIKE '55%'
      AND substring(v_input_digits from 5 for 1) = '9'
  )
  SELECT array_agg(DISTINCT phone)
  INTO v_phone_variants
  FROM variants
  WHERE phone IS NOT NULL
    AND length(phone) >= 8;

  /*
    Busca cliente ativo pelo telefone.
  */
  SELECT
    c.id,
    c.full_name,
    c.phone,
    c.email,
    c.seller_id,
    c.is_active
  INTO v_client
  FROM contacts.clients c
  WHERE c.is_active = true
    AND (
      regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = ANY(v_phone_variants)

      OR regexp_replace(
        regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'),
        '^55',
        ''
      ) = ANY(v_phone_variants)

      OR (
        length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) = 11
        AND substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 3 for 1) = '9'
        AND (
          substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 1 for 2)
          ||
          substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 4)
        ) = ANY(v_phone_variants)
      )

      OR (
        length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) = 13
        AND regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') LIKE '55%'
        AND substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 5 for 1) = '9'
        AND (
          '55'
          ||
          substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 3 for 2)
          ||
          substring(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') from 6)
        ) = ANY(v_phone_variants)
      )
    )
  ORDER BY c.updated_at DESC, c.id DESC
  LIMIT 1;

  IF v_client.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'has_client', false,
      'has_active_order', false,
      'bot_route', 'NEW_ATTENDANCE',
      'bot_status', 'CLIENT_NOT_FOUND',
      'phone_received', p_phone,
      'phone_variants', v_phone_variants,
      'message', 'Não encontrei cadastro vinculado a este telefone. Vamos iniciar um novo atendimento.'
    );
  END IF;

  /*
    Busca pedido ativo mais recente.
  */
  SELECT
    so.id,
    so.client_id,
    so.seller_id,
    so.order_date,
    so.status,
    so.total_amount,
    so.subtotal,
    so.discount,
    so.shipping_value,
    so.payment_fee_value,
    so.created_at,
    so.updated_at,
    s.name AS seller_name
  INTO v_order
  FROM orders.sale_orders so
  LEFT JOIN contacts.sellers s ON s.id = so.seller_id
  WHERE so.client_id = v_client.id
    AND so.status = ANY(p_active_statuses)
  ORDER BY so.order_date DESC, so.updated_at DESC, so.id DESC
  LIMIT 1;

  IF v_order.id IS NULL THEN
    RETURN jsonb_build_object(
      'success', true,
      'has_client', true,
      'has_active_order', false,
      'bot_route', 'NEW_ATTENDANCE',
      'bot_status', 'NO_ACTIVE_ORDER',
      'client', jsonb_build_object(
        'id', v_client.id,
        'full_name', v_client.full_name,
        'phone', v_client.phone,
        'email', v_client.email
      ),
      'message', 'Identifiquei seu cadastro, mas não encontrei nenhum pedido ativo. Vamos iniciar um novo atendimento.'
    );
  END IF;

  /*
    Busca último tracking do pedido.
  */
  SELECT
    sot.id,
    sot.status,
    sot.tracking_code,
    sot.tracking_url,
    sot.carrier_name,
    sot.shipped_at,
    sot.delivered_at,
    sot.occurrence_at,
    sot.location,
    sot.description,
    sot.melhor_envio_order_id,
    sot.melhor_envio_protocol,
    sot.melhor_envio_purchase_id,
    sot.melhor_envio_self_tracking,
    sot.label_pdf_url,
    sot.label_jpeg_url,
    sot.label_zpl_url
  INTO v_tracking
  FROM orders.sale_order_tracking sot
  WHERE sot.sale_order_id = v_order.id
  ORDER BY sot.occurrence_at DESC, sot.id DESC
  LIMIT 1;

  /*
    Se tiver tracking, ele manda no status.
    Se não tiver tracking, usa status do pedido.
  */
  v_effective_status := lower(coalesce(v_tracking.status, v_order.status));

  /*
    Mapeamento oficial do fluxo do bot.
  */
  IF v_effective_status = 'received' THEN
    v_bot_route := 'ACTIVE_ORDER_RECEIVED';
    v_bot_status := 'ORDER_RECEIVED_BY_CARRIER';
    v_message := 'Encontrei seu pedido. Ele já foi recebido pela transportadora e está em preparação para envio.';

  ELSIF v_effective_status = 'posted' THEN
    v_bot_route := 'ACTIVE_ORDER_TRACKING';
    v_bot_status := 'ORDER_POSTED';
    v_message := 'Encontrei seu pedido. Ele já foi postado e está em trânsito.';

  ELSIF v_effective_status = 'delivered' THEN
    v_bot_route := 'ORDER_DELIVERED';
    v_bot_status := 'ORDER_DELIVERED';
    v_message := 'Encontrei seu pedido. Ele consta como entregue.';

  ELSIF v_effective_status = 'cancelled' THEN
    v_bot_route := 'ORDER_CANCELLED';
    v_bot_status := 'ORDER_CANCELLED';
    v_message := 'Encontrei seu pedido, mas ele consta como cancelado. Vou te direcionar para atendimento.';

  ELSIF v_effective_status = 'paid' THEN
    v_bot_route := 'ACTIVE_ORDER_PREPARING';
    v_bot_status := 'ORDER_PAID';
    v_message := 'Encontrei seu pedido. O pagamento foi identificado e o pedido está em preparação.';

  ELSIF v_effective_status = 'confirmed' THEN
    v_bot_route := 'ACTIVE_ORDER_CONFIRMED';
    v_bot_status := 'ORDER_CONFIRMED';
    v_message := 'Encontrei seu pedido ativo. Ele está confirmado.';

  ELSIF v_effective_status = 'em_transito' THEN
    v_bot_route := 'ACTIVE_ORDER_TRACKING';
    v_bot_status := 'ORDER_IN_TRANSIT';
    v_message := 'Encontrei seu pedido. Ele está em trânsito.';

  ELSE
    v_bot_route := 'ACTIVE_ORDER_GENERIC';
    v_bot_status := 'ACTIVE_ORDER_FOUND';
    v_message := 'Encontrei um pedido ativo vinculado ao seu cadastro.';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'has_client', true,
    'has_active_order', true,
    'bot_route', v_bot_route,
    'bot_status', v_bot_status,
    'message', v_message,

    'client', jsonb_build_object(
      'id', v_client.id,
      'full_name', v_client.full_name,
      'phone', v_client.phone,
      'email', v_client.email
    ),

    'order', jsonb_build_object(
      'id', v_order.id,
      'status', v_order.status,
      'order_date', v_order.order_date,
      'total_amount', v_order.total_amount,
      'seller_id', v_order.seller_id,
      'seller_name', v_order.seller_name
    ),

    'tracking', CASE
      WHEN v_tracking.id IS NULL THEN NULL
      ELSE jsonb_build_object(
        'id', v_tracking.id,
        'status', v_tracking.status,
        'tracking_code', v_tracking.tracking_code,
        'tracking_url', v_tracking.tracking_url,
        'carrier_name', v_tracking.carrier_name,
        'occurrence_at', v_tracking.occurrence_at,
        'shipped_at', v_tracking.shipped_at,
        'delivered_at', v_tracking.delivered_at,
        'location', v_tracking.location,
        'description', v_tracking.description,
        'melhor_envio_order_id', v_tracking.melhor_envio_order_id,
        'melhor_envio_protocol', v_tracking.melhor_envio_protocol,
        'melhor_envio_purchase_id', v_tracking.melhor_envio_purchase_id,
        'melhor_envio_self_tracking', v_tracking.melhor_envio_self_tracking,
        'label_pdf_url', v_tracking.label_pdf_url,
        'label_jpeg_url', v_tracking.label_jpeg_url,
        'label_zpl_url', v_tracking.label_zpl_url
      )
    END
  );
END;
$$;


--
-- Name: get_crm_indicators(text, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_crm_indicators(p_start_date text DEFAULT NULL::text, p_end_date text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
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
      then round((coalesce(sum(so.subtotal - coalesce(so.discount, 0)), 0) - coalesce(sum(oc.cmv), 0))
        / sum(so.subtotal - coalesce(so.discount, 0)) * 100, 1)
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
      then round((m.net_revenue - m.cmv) / m.net_revenue * 100, 1)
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
$$;


--
-- Name: get_melhor_envio_order_id_by_sale_order_id(bigint); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_melhor_envio_order_id_by_sale_order_id(p_sale_order_id bigint) RETURNS TABLE(sale_order_id bigint, melhor_envio_order_id text, tracking_code text, label_pdf_url text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  select
    sot.sale_order_id,
    sot.melhor_envio_order_id,
    sot.tracking_code,
    sot.label_pdf_url
  from orders.sale_order_tracking sot
  where sot.sale_order_id = p_sale_order_id
    and sot.melhor_envio_order_id is not null
  order by sot.created_at desc
  limit 1;
$$;


--
-- Name: get_melhor_envio_tracking_sync_candidates(integer); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_melhor_envio_tracking_sync_candidates(p_limit integer DEFAULT 100) RETURNS TABLE(tracking_id bigint, sale_order_id bigint, current_tracking_status text, melhor_envio_order_id text, melhor_envio_protocol text, tracking_code text, created_at timestamp with time zone)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  select
    sot.id as tracking_id,
    sot.sale_order_id,
    sot.status as current_tracking_status,
    sot.melhor_envio_order_id,
    sot.melhor_envio_protocol,
    sot.tracking_code,
    sot.created_at
  from orders.sale_order_tracking sot
  where sot.melhor_envio_order_id is not null
    and sot.status not in ('delivered', 'cancelled')
  order by sot.created_at asc
  limit greatest(1, least(coalesce(p_limit, 100), 100));
$$;


--
-- Name: get_orders_with_sellers(date, date); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_orders_with_sellers(p_start_date date, p_end_date date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    SET "TimeZone" TO 'America/Sao_Paulo'
    AS $$
DECLARE
    v_result jsonb;
BEGIN
    IF p_start_date IS NULL OR p_end_date IS NULL THEN
        RAISE EXCEPTION 'p_start_date e p_end_date são obrigatórios'
            USING ERRCODE = '22004';
    END IF;

    IF p_start_date > p_end_date THEN
        RAISE EXCEPTION 'p_start_date não pode ser maior que p_end_date'
            USING ERRCODE = '22007';
    END IF;

    WITH period_orders AS MATERIALIZED (
        SELECT
            so.id,
            so.seller_id,
            so.order_date,
            so.status::text AS status,
            COALESCE(so.total_amount, 0)::numeric AS total_amount,
            to_jsonb(so) AS order_data,
            s.id AS linked_seller_id,
            s.name::text AS seller_name,
            s.email::text AS seller_email,
            s.phone::text AS seller_phone,
            s.is_active AS seller_is_active,
            EXISTS (
                SELECT 1
                FROM orders.abacatepay_payments AS ap
                WHERE ap.sale_order_id = so.id
                  AND LOWER(
                        COALESCE(ap.payment_status, ap.status, '')
                      ) = 'refunded'
            ) AS is_refunded
        FROM orders.sale_orders AS so
        LEFT JOIN contacts.sellers AS s
            ON s.id = so.seller_id
        WHERE so.order_date >= p_start_date
          AND so.order_date < (p_end_date + 1)
    ),

    status_summary AS (
        SELECT
            po.status,
            COUNT(*)::bigint AS orders,
            SUM(po.total_amount)::numeric AS revenue
        FROM period_orders AS po
        GROUP BY po.status
    ),

    seller_summary AS (
        SELECT
            po.linked_seller_id AS seller_id,
            po.seller_name,
            COUNT(*)::bigint AS orders,
            SUM(po.total_amount)::numeric AS revenue,
            COUNT(*) FILTER (
                WHERE po.status IN ('paid', 'fulfilled', 'em_transito')
                  AND NOT po.is_refunded
            )::bigint AS valid_sales,
            COALESCE(
                SUM(po.total_amount) FILTER (
                    WHERE po.status IN ('paid', 'fulfilled', 'em_transito')
                      AND NOT po.is_refunded
                ),
                0
            )::numeric AS valid_revenue
        FROM period_orders AS po
        WHERE po.linked_seller_id IS NOT NULL
        GROUP BY po.linked_seller_id, po.seller_name
    )

    SELECT jsonb_build_object(
        'period', jsonb_build_object(
            'start_date', p_start_date,
            'end_date', p_end_date,
            'days', (p_end_date - p_start_date + 1)
        ),
        'summary', jsonb_build_object(
            'total_orders', COUNT(*)::bigint,
            'total_amount', ROUND(COALESCE(SUM(po.total_amount), 0), 2),
            'orders_with_seller',
                COUNT(*) FILTER (
                    WHERE po.linked_seller_id IS NOT NULL
                )::bigint,
            'orders_without_seller',
                COUNT(*) FILTER (
                    WHERE po.linked_seller_id IS NULL
                )::bigint,
            'refunded_orders',
                COUNT(*) FILTER (
                    WHERE po.is_refunded
                )::bigint,
            'valid_sales',
                COUNT(*) FILTER (
                    WHERE po.status IN ('paid', 'fulfilled', 'em_transito')
                      AND NOT po.is_refunded
                )::bigint,
            'valid_revenue',
                ROUND(
                    COALESCE(
                        SUM(po.total_amount) FILTER (
                            WHERE po.status IN (
                                'paid',
                                'fulfilled',
                                'em_transito'
                            )
                              AND NOT po.is_refunded
                        ),
                        0
                    ),
                    2
                )
        ),
        'by_status', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'status', ss.status,
                        'orders', ss.orders,
                        'revenue', ROUND(ss.revenue, 2)
                    )
                    ORDER BY ss.revenue DESC, ss.status
                )
                FROM status_summary AS ss
            ),
            '[]'::jsonb
        ),
        'by_seller', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'seller_id', ss.seller_id,
                        'name', ss.seller_name,
                        'orders', ss.orders,
                        'revenue', ROUND(ss.revenue, 2),
                        'valid_sales', ss.valid_sales,
                        'valid_revenue', ROUND(ss.valid_revenue, 2)
                    )
                    ORDER BY ss.valid_revenue DESC, ss.seller_id
                )
                FROM seller_summary AS ss
            ),
            '[]'::jsonb
        ),
        'orders', COALESCE(
            jsonb_agg(
                po.order_data
                || jsonb_build_object(
                    'is_refunded', po.is_refunded,
                    'has_linked_seller',
                        po.linked_seller_id IS NOT NULL,
                    'seller',
                        CASE
                            WHEN po.linked_seller_id IS NULL THEN NULL
                            ELSE jsonb_build_object(
                                'id', po.linked_seller_id,
                                'name', po.seller_name,
                                'email', po.seller_email,
                                'phone', po.seller_phone,
                                'is_active', po.seller_is_active
                            )
                        END
                )
                ORDER BY po.order_date DESC, po.id DESC
            ),
            '[]'::jsonb
        )
    )
    INTO v_result
    FROM period_orders AS po;

    RETURN v_result;
END;
$$;


--
-- Name: get_paid_sales_by_seller(text, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_paid_sales_by_seller(p_start_date text DEFAULT NULL::text, p_end_date text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    SET "TimeZone" TO 'America/Sao_Paulo'
    AS $$
DECLARE
    v_start_date   date;
    v_end_date     date;
    v_totals       jsonb;
    v_sellers      jsonb;
    v_daily_series jsonb;
BEGIN
    -- Null, string vazia ou somente espaços significam histórico completo.
    v_start_date := NULLIF(TRIM(p_start_date), '')::date;
    v_end_date   := NULLIF(TRIM(p_end_date), '')::date;

    IF v_start_date IS NOT NULL
       AND v_end_date IS NOT NULL
       AND v_start_date > v_end_date THEN
        RAISE EXCEPTION 'p_start_date não pode ser maior que p_end_date'
            USING ERRCODE = '22007';
    END IF;

    -- ---------------------------------------------------------------------
    -- Totais dos pagamentos efetivamente pagos no período.
    -- Cada sale_order_id é contabilizado uma única vez.
    -- ---------------------------------------------------------------------
    WITH paid_orders AS MATERIALIZED (
        SELECT DISTINCT ON (ap.sale_order_id)
            ap.sale_order_id,
            ap.id AS payment_id,
            ap.paid_at,
            ap.total_amount::numeric AS paid_amount
        FROM orders.abacatepay_payments AS ap
        WHERE ap.payment_status = 'paid'
          AND (v_start_date IS NULL OR ap.paid_at >= v_start_date)
          AND (v_end_date IS NULL OR ap.paid_at < (v_end_date + 1))
          AND NOT EXISTS (
              SELECT 1
              FROM orders.abacatepay_payments AS refunded
              WHERE refunded.sale_order_id = ap.sale_order_id
                AND refunded.payment_status = 'refunded'
          )
        ORDER BY
            ap.sale_order_id,
            ap.paid_at DESC NULLS LAST,
            ap.id DESC
    ),
    paid_details AS (
        SELECT
            po.sale_order_id,
            po.paid_at,
            po.paid_amount,
            so.seller_id,
            s.id AS linked_seller_id
        FROM paid_orders AS po
        INNER JOIN orders.sale_orders AS so
            ON so.id = po.sale_order_id
        LEFT JOIN contacts.sellers AS s
            ON s.id = so.seller_id
    )
    SELECT jsonb_build_object(
        'paid_orders', COUNT(*),
        'revenue', COALESCE(ROUND(SUM(pd.paid_amount), 2), 0),
        'avg_ticket', COALESCE(ROUND(AVG(pd.paid_amount), 2), 0),
        'sellers_with_sales',
            COUNT(DISTINCT pd.linked_seller_id) FILTER (
                WHERE pd.linked_seller_id IS NOT NULL
            ),
        'orders_with_seller',
            COUNT(*) FILTER (
                WHERE pd.linked_seller_id IS NOT NULL
            ),
        'orders_without_seller',
            COUNT(*) FILTER (
                WHERE pd.linked_seller_id IS NULL
            ),
        'revenue_with_seller',
            COALESCE(
                ROUND(
                    SUM(pd.paid_amount) FILTER (
                        WHERE pd.linked_seller_id IS NOT NULL
                    ),
                    2
                ),
                0
            ),
        'revenue_without_seller',
            COALESCE(
                ROUND(
                    SUM(pd.paid_amount) FILTER (
                        WHERE pd.linked_seller_id IS NULL
                    ),
                    2
                ),
                0
            ),
        'first_paid_sale', MIN(pd.paid_at),
        'last_paid_sale', MAX(pd.paid_at)
    )
    INTO v_totals
    FROM paid_details AS pd;

    -- ---------------------------------------------------------------------
    -- Quantidade de vendas e faturamento por vendedor.
    -- O vendedor vem do cabeçalho do pedido: sale_orders.seller_id.
    -- ---------------------------------------------------------------------
    WITH paid_orders AS MATERIALIZED (
        SELECT DISTINCT ON (ap.sale_order_id)
            ap.sale_order_id,
            ap.paid_at,
            ap.total_amount::numeric AS paid_amount
        FROM orders.abacatepay_payments AS ap
        WHERE ap.payment_status = 'paid'
          AND (v_start_date IS NULL OR ap.paid_at >= v_start_date)
          AND (v_end_date IS NULL OR ap.paid_at < (v_end_date + 1))
          AND NOT EXISTS (
              SELECT 1
              FROM orders.abacatepay_payments AS refunded
              WHERE refunded.sale_order_id = ap.sale_order_id
                AND refunded.payment_status = 'refunded'
          )
        ORDER BY
            ap.sale_order_id,
            ap.paid_at DESC NULLS LAST,
            ap.id DESC
    ),
    seller_totals AS (
        SELECT
            s.id AS seller_id,
            s.name::text AS seller_name,
            s.is_active,
            COUNT(*)::bigint AS sales,
            SUM(po.paid_amount)::numeric AS revenue,
            AVG(po.paid_amount)::numeric AS avg_ticket,
            MIN(po.paid_at) AS first_paid_sale,
            MAX(po.paid_at) AS last_paid_sale
        FROM paid_orders AS po
        INNER JOIN orders.sale_orders AS so
            ON so.id = po.sale_order_id
        INNER JOIN contacts.sellers AS s
            ON s.id = so.seller_id
        GROUP BY s.id, s.name, s.is_active
    ),
    ranked AS (
        SELECT
            st.*,
            RANK() OVER (
                ORDER BY st.sales DESC
            )::bigint AS sales_position,
            RANK() OVER (
                ORDER BY st.revenue DESC
            )::bigint AS revenue_position,
            SUM(st.sales) OVER ()::numeric AS team_sales,
            SUM(st.revenue) OVER ()::numeric AS team_revenue
        FROM seller_totals AS st
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'seller_id', r.seller_id,
                'name', r.seller_name,
                'is_active', r.is_active,
                'sales', r.sales,
                'revenue', ROUND(r.revenue, 2),
                'avg_ticket', ROUND(r.avg_ticket, 2),
                'first_paid_sale', r.first_paid_sale,
                'last_paid_sale', r.last_paid_sale,
                'sales_position', r.sales_position,
                'revenue_position', r.revenue_position,
                'team_sales_pct',
                    ROUND(
                        r.sales::numeric / NULLIF(r.team_sales, 0) * 100,
                        2
                    ),
                'team_revenue_pct',
                    ROUND(
                        r.revenue / NULLIF(r.team_revenue, 0) * 100,
                        2
                    )
            )
            ORDER BY r.sales DESC, r.revenue DESC, r.seller_id
        ),
        '[]'::jsonb
    )
    INTO v_sellers
    FROM ranked AS r;

    -- ---------------------------------------------------------------------
    -- Série diária da equipe dentro do período selecionado.
    -- ---------------------------------------------------------------------
    WITH paid_orders AS MATERIALIZED (
        SELECT DISTINCT ON (ap.sale_order_id)
            ap.sale_order_id,
            ap.paid_at,
            ap.total_amount::numeric AS paid_amount
        FROM orders.abacatepay_payments AS ap
        WHERE ap.payment_status = 'paid'
          AND (v_start_date IS NULL OR ap.paid_at >= v_start_date)
          AND (v_end_date IS NULL OR ap.paid_at < (v_end_date + 1))
          AND NOT EXISTS (
              SELECT 1
              FROM orders.abacatepay_payments AS refunded
              WHERE refunded.sale_order_id = ap.sale_order_id
                AND refunded.payment_status = 'refunded'
          )
        ORDER BY
            ap.sale_order_id,
            ap.paid_at DESC NULLS LAST,
            ap.id DESC
    )
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'date', daily.sale_date,
                'sales', daily.sales,
                'revenue', ROUND(daily.revenue, 2),
                'avg_ticket', ROUND(daily.avg_ticket, 2)
            )
            ORDER BY daily.sale_date
        ),
        '[]'::jsonb
    )
    INTO v_daily_series
    FROM (
        SELECT
            po.paid_at::date AS sale_date,
            COUNT(*)::bigint AS sales,
            SUM(po.paid_amount)::numeric AS revenue,
            AVG(po.paid_amount)::numeric AS avg_ticket
        FROM paid_orders AS po
        WHERE po.paid_at IS NOT NULL
        GROUP BY po.paid_at::date
    ) AS daily;

    RETURN jsonb_build_object(
        'generated_at', NOW(),
        'period', jsonb_build_object(
            'start_date', v_start_date,
            'end_date', v_end_date,
            'date_reference', 'abacatepay_payments.paid_at'
        ),
        'totals', v_totals,
        'sellers', v_sellers,
        'daily_series', v_daily_series
    );
END;
$$;


--
-- Name: get_purchase_orders(bigint, bigint, date, date, text, text, integer, integer); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_purchase_orders(p_id bigint DEFAULT NULL::bigint, p_supplier_id bigint DEFAULT NULL::bigint, p_order_date_from date DEFAULT NULL::date, p_order_date_to date DEFAULT NULL::date, p_status text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF orders.purchase_orders
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  SELECT po.*
  FROM orders.purchase_orders po
  WHERE (p_id IS NULL OR po.id = p_id)
    AND (p_supplier_id IS NULL OR po.supplier_id = p_supplier_id)
    AND (p_order_date_from IS NULL OR po.order_date >= p_order_date_from)
    AND (p_order_date_to IS NULL OR po.order_date <= p_order_date_to)
    AND (p_status IS NULL OR po.status ILIKE '%' || p_status || '%')
    AND (p_notes IS NULL OR po.notes ILIKE '%' || p_notes || '%')
  ORDER BY po.order_date DESC, po.id DESC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_sale_order_items(bigint, bigint, bigint, bigint, numeric, numeric, numeric, numeric, integer, integer); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_sale_order_items(p_id bigint DEFAULT NULL::bigint, p_sale_order_id bigint DEFAULT NULL::bigint, p_product_id bigint DEFAULT NULL::bigint, p_seller_id bigint DEFAULT NULL::bigint, p_quantity numeric DEFAULT NULL::numeric, p_unit_price numeric DEFAULT NULL::numeric, p_unit_cost numeric DEFAULT NULL::numeric, p_discount numeric DEFAULT NULL::numeric, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF orders.sale_order_items
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  SELECT soi.*
  FROM orders.sale_order_items soi
  WHERE (p_id IS NULL OR soi.id = p_id)
    AND (p_sale_order_id IS NULL OR soi.sale_order_id = p_sale_order_id)
    AND (p_product_id IS NULL OR soi.product_id = p_product_id)
    AND (p_seller_id IS NULL OR soi.seller_id = p_seller_id)
    AND (p_quantity IS NULL OR soi.quantity = p_quantity)
    AND (p_unit_price IS NULL OR soi.unit_price = p_unit_price)
    AND (p_unit_cost IS NULL OR soi.unit_cost = p_unit_cost)
    AND (p_discount IS NULL OR soi.discount = p_discount)
  ORDER BY soi.id DESC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_sale_order_shipping_context(bigint); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_sale_order_shipping_context(p_sale_order_id bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'contacts', 'catalog', 'public'
    AS $$
declare
  v_result jsonb;
begin
  if p_sale_order_id is null then
    raise exception 'p_sale_order_id é obrigatório';
  end if;

  select jsonb_build_object(
    'sale_order', jsonb_build_object(
      'id', so.id,
      'client_id', so.client_id,
      'status', so.status,
      'subtotal', so.subtotal,
      'shipping_value', coalesce(so.shipping_value, 0),
      'payment_fee_value', coalesce(so.payment_fee_value, 0),
      'total_amount', so.total_amount,
      'created_at', so.created_at
    ),
    'client', jsonb_build_object(
      'id', c.id,
      'full_name', c.full_name,
      'phone', c.phone,
      'email', c.email,
      'cpf', c.cpf
    ),
    'delivery_address', jsonb_build_object(
      'street', coalesce(c.delivery_street, c.main_street),
      'number', coalesce(c.delivery_number, c.main_number),
      'neighborhood', coalesce(c.delivery_neighborhood, c.main_neighborhood),
      'city', coalesce(c.delivery_city, c.main_city),
      'state', coalesce(c.delivery_state, c.main_state),
      'zip_code', regexp_replace(coalesce(c.delivery_zip_code, c.main_zip_code, ''), '\D', '', 'g'),
      'complement', coalesce(c.delivery_complement, c.main_complement)
    ),
    'items', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'sale_order_item_id', soi.id,
          'product_id', soi.product_id,
          'quantity', soi.quantity,
          'unit_price', soi.unit_price,
          'total_price', soi.quantity * soi.unit_price,
          'product_name', p.name,
          'product_code', p.code
        )
      ) filter (where soi.id is not null),
      '[]'::jsonb
    ),
    'default_package', jsonb_build_object(
      'height', 8,
      'width', 11,
      'length', 16,
      'weight', 0.10
    ),
    'sender', jsonb_build_object(
      'name', 'Gustavo Wesley',
      'phone', '12982689574',
      'document', '62682097375',
      'address', 'Avenida Santa Cruz Do Areao',
      'number', '705',
      'district', 'Vila Areao',
      'city', 'Taubaté',
      'state_abbr', 'SP',
      'postal_code', '12061100'
    )
  )
  into v_result
  from orders.sale_orders so
  join contacts.clients c on c.id = so.client_id
  left join orders.sale_order_items soi on soi.sale_order_id = so.id
  left join catalog.products p on p.id = soi.product_id
  where so.id = p_sale_order_id
  group by so.id, c.id;

  if v_result is null then
    raise exception 'Pedido % não encontrado', p_sale_order_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'data', v_result
  );
end;
$$;


--
-- Name: get_sale_orders(bigint, bigint, bigint, date, date, text, text, integer, integer); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_sale_orders(p_id bigint DEFAULT NULL::bigint, p_client_id bigint DEFAULT NULL::bigint, p_seller_id bigint DEFAULT NULL::bigint, p_order_date_from date DEFAULT NULL::date, p_order_date_to date DEFAULT NULL::date, p_status text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0) RETURNS SETOF orders.sale_orders
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  SELECT so.*
  FROM orders.sale_orders so
  WHERE (p_id IS NULL OR so.id = p_id)
    AND (p_client_id IS NULL OR so.client_id = p_client_id)
    AND (p_seller_id IS NULL OR so.seller_id = p_seller_id)
    AND (p_order_date_from IS NULL OR so.order_date >= p_order_date_from)
    AND (p_order_date_to IS NULL OR so.order_date <= p_order_date_to)
    AND (p_status IS NULL OR so.status ILIKE '%' || p_status || '%')
    AND (p_notes IS NULL OR so.notes ILIKE '%' || p_notes || '%')
  ORDER BY so.created_at DESC, so.id DESC
  LIMIT GREATEST(p_limit, 1)
  OFFSET GREATEST(p_offset, 0);
$$;


--
-- Name: get_sales_by_seller(date, date); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_sales_by_seller(p_start_date date, p_end_date date) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'pg_temp'
    SET "TimeZone" TO 'America/Sao_Paulo'
    AS $_$
DECLARE
    v_result jsonb;
BEGIN
    IF p_start_date IS NULL OR p_end_date IS NULL THEN
        RAISE EXCEPTION 'p_start_date e p_end_date são obrigatórios'
            USING ERRCODE = '22004';
    END IF;

    IF p_start_date > p_end_date THEN
        RAISE EXCEPTION 'p_start_date não pode ser maior que p_end_date'
            USING ERRCODE = '22007';
    END IF;

    WITH
    params AS (
        SELECT
            p_start_date AS start_date,
            p_end_date AS end_date,
            (p_end_date - p_start_date + 1)::integer AS period_days,
            (p_start_date - (p_end_date - p_start_date + 1))::date
                AS previous_start_date,
            (p_start_date - 1)::date AS previous_end_date
    ),

    /*
     * Não fazemos JOIN direto com pagamentos para não multiplicar pedidos
     * que possuam mais de uma tentativa de pagamento.
     */
    eligible_orders AS (
        SELECT
            so.id,
            so.seller_id,
            so.total_amount::numeric AS total_amount,
            COALESCE(so.total_profit, 0)::numeric AS total_profit,
            COALESCE(so.margin_percent, 0)::numeric AS margin_percent,
            so.order_date,
            so.status::text AS status,
            CASE
                WHEN COALESCE(
                    to_jsonb(so) ->> 'client_id',
                    to_jsonb(so) ->> 'customer_id'
                ) ~ '^[0-9]+$'
                THEN COALESCE(
                    to_jsonb(so) ->> 'client_id',
                    to_jsonb(so) ->> 'customer_id'
                )::bigint
                ELSE NULL
            END AS client_id
        FROM orders.sale_orders AS so
        WHERE so.status IN ('paid', 'fulfilled')
          AND NOT EXISTS (
              SELECT 1
              FROM orders.abacatepay_payments AS ap
              WHERE ap.sale_order_id = so.id
                AND LOWER(COALESCE(ap.payment_status, ap.status, ''))
                    = 'refunded'
          )
    ),

    current_orders AS MATERIALIZED (
        SELECT eo.*
        FROM eligible_orders AS eo
        CROSS JOIN params AS p
        WHERE eo.order_date >= p.start_date
          AND eo.order_date < (p.end_date + 1)
    ),

    previous_orders AS MATERIALIZED (
        SELECT eo.*
        FROM eligible_orders AS eo
        CROSS JOIN params AS p
        WHERE eo.order_date >= p.previous_start_date
          AND eo.order_date < (p.previous_end_date + 1)
    ),

    seller_base AS (
        SELECT
            s.id AS seller_id,
            s.name::text AS seller_name,
            COUNT(co.id)::bigint AS total_sales,
            COALESCE(SUM(co.total_amount), 0)::numeric AS gross_revenue,
            COALESCE(AVG(co.total_amount), 0)::numeric AS average_ticket,
            COALESCE(MAX(co.total_amount), 0)::numeric AS highest_sale,
            COALESCE(MIN(co.total_amount), 0)::numeric AS lowest_sale,
            COALESCE(SUM(co.total_profit), 0)::numeric AS total_profit,
            COALESCE(AVG(co.margin_percent), 0)::numeric AS average_margin,
            MIN(co.order_date) AS first_sale,
            MAX(co.order_date) AS last_sale,
            COUNT(DISTINCT co.order_date::date)::bigint AS days_with_sales,
            COUNT(DISTINCT co.client_id)
                FILTER (WHERE co.client_id IS NOT NULL)::bigint AS unique_clients,
            COUNT(*) FILTER (WHERE co.status = 'paid')::bigint AS paid_orders,
            COUNT(*) FILTER (WHERE co.status = 'fulfilled')::bigint
                AS fulfilled_orders
        FROM current_orders AS co
        INNER JOIN contacts.sellers AS s
            ON s.id = co.seller_id
        GROUP BY s.id, s.name
    ),

    previous_seller_base AS (
        SELECT
            po.seller_id,
            COUNT(po.id)::bigint AS total_sales,
            COALESCE(SUM(po.total_amount), 0)::numeric AS gross_revenue,
            COALESCE(AVG(po.total_amount), 0)::numeric AS average_ticket
        FROM previous_orders AS po
        GROUP BY po.seller_id
    ),

    ranked AS (
        SELECT
            sb.*,
            RANK() OVER (
                ORDER BY sb.gross_revenue DESC
            )::bigint AS revenue_rank,
            RANK() OVER (
                ORDER BY sb.total_sales DESC
            )::bigint AS sales_rank,
            RANK() OVER (
                ORDER BY sb.average_ticket DESC
            )::bigint AS ticket_rank,
            LAG(sb.gross_revenue) OVER (
                ORDER BY sb.gross_revenue DESC, sb.seller_id
            ) AS revenue_above,
            FIRST_VALUE(sb.gross_revenue) OVER (
                ORDER BY sb.gross_revenue DESC, sb.seller_id
            ) AS leader_revenue,
            AVG(sb.gross_revenue) OVER () AS team_average_revenue,
            SUM(sb.gross_revenue) OVER () AS team_revenue,
            SUM(sb.total_sales) OVER () AS team_sales
        FROM seller_base AS sb
    ),

    team_summary AS (
        SELECT
            COALESCE(SUM(sb.gross_revenue), 0)::numeric AS gross_revenue,
            COALESCE(SUM(sb.total_sales), 0)::bigint AS total_sales,
            CASE
                WHEN COALESCE(SUM(sb.total_sales), 0) = 0 THEN 0
                ELSE SUM(sb.gross_revenue) / SUM(sb.total_sales)
            END::numeric AS average_ticket,
            COUNT(sb.seller_id)::bigint AS seller_count,
            COALESCE(MAX(sb.highest_sale), 0)::numeric AS highest_sale,
            COALESCE(MIN(sb.lowest_sale), 0)::numeric AS lowest_sale,
            CASE
                WHEN COUNT(sb.seller_id) = 0 THEN 0
                ELSE SUM(sb.gross_revenue) / COUNT(sb.seller_id)
            END::numeric AS average_revenue_per_seller
        FROM seller_base AS sb
    ),

    date_series AS (
        SELECT gs::date AS sale_date
        FROM params AS p
        CROSS JOIN LATERAL generate_series(
            p.start_date::timestamp,
            p.end_date::timestamp,
            interval '1 day'
        ) AS gs
    ),

    daily_sales AS (
        SELECT
            co.seller_id,
            co.order_date::date AS sale_date,
            COUNT(co.id)::bigint AS sales,
            SUM(co.total_amount)::numeric AS revenue
        FROM current_orders AS co
        GROUP BY co.seller_id, co.order_date::date
    ),

    timeline_by_seller AS (
        SELECT
            sb.seller_id,
            jsonb_agg(
                jsonb_build_object(
                    'date', ds.sale_date,
                    'sales', COALESCE(d.sales, 0),
                    'revenue', ROUND(COALESCE(d.revenue, 0), 2)
                )
                ORDER BY ds.sale_date
            ) AS timeline
        FROM seller_base AS sb
        CROSS JOIN date_series AS ds
        LEFT JOIN daily_sales AS d
            ON d.seller_id = sb.seller_id
           AND d.sale_date = ds.sale_date
        GROUP BY sb.seller_id
    ),

    product_sales AS (
        SELECT
            co.seller_id,
            COALESCE(
                aop.abacate_product_id,
                aop.public_code,
                aop.id::text
            ) AS product_id,
            COALESCE(aop.name, 'Produto sem nome')::text AS product_name,
            COUNT(aop.id)::bigint AS quantity,
            SUM(
                COALESCE(
                    aop.final_amount,
                    aop.base_amount,
                    aop.price_cents::numeric / 100,
                    0
                )
            )::numeric AS revenue
        FROM current_orders AS co
        INNER JOIN orders.abacatepay_order_products AS aop
            ON aop.sale_order_id = co.id
        GROUP BY
            co.seller_id,
            COALESCE(
                aop.abacate_product_id,
                aop.public_code,
                aop.id::text
            ),
            COALESCE(aop.name, 'Produto sem nome')
    ),

    products_by_seller AS (
        SELECT
            ps.seller_id,
            jsonb_agg(
                jsonb_build_object(
                    'product_id', ps.product_id,
                    'product', ps.product_name,
                    'quantity', ps.quantity,
                    'revenue', ROUND(ps.revenue, 2)
                )
                ORDER BY ps.revenue DESC, ps.product_name
            ) AS products,
            SUM(ps.quantity)::bigint AS products_sold
        FROM product_sales AS ps
        GROUP BY ps.seller_id
    ),

    current_client_sales AS (
        SELECT
            co.seller_id,
            co.client_id,
            COUNT(co.id)::bigint AS sales_in_period
        FROM current_orders AS co
        WHERE co.client_id IS NOT NULL
        GROUP BY co.seller_id, co.client_id
    ),

    client_history AS (
        SELECT
            ccs.seller_id,
            ccs.client_id,
            ccs.sales_in_period,
            MIN(eo.order_date) AS first_order_date,
            COUNT(eo.id)::bigint AS lifetime_orders
        FROM current_client_sales AS ccs
        INNER JOIN eligible_orders AS eo
            ON eo.client_id = ccs.client_id
        GROUP BY ccs.seller_id, ccs.client_id, ccs.sales_in_period
    ),

    clients_by_seller AS (
        SELECT
            ch.seller_id,
            COUNT(*)::bigint AS unique_clients,
            COUNT(*) FILTER (
                WHERE ch.lifetime_orders > 1
            )::bigint AS recurring_clients,
            COUNT(*) FILTER (
                WHERE ch.first_order_date >= p.start_date
                  AND ch.first_order_date < (p.end_date + 1)
            )::bigint AS new_clients
        FROM client_history AS ch
        CROSS JOIN params AS p
        GROUP BY ch.seller_id
    ),

    best_day AS (
        SELECT seller_id, sale_date, sales, revenue
        FROM (
            SELECT
                ds.*,
                ROW_NUMBER() OVER (
                    PARTITION BY ds.seller_id
                    ORDER BY ds.revenue DESC, ds.sales DESC, ds.sale_date
                ) AS row_number
            FROM daily_sales AS ds
        ) AS ranked_days
        WHERE row_number = 1
    ),

    weekday_sales AS (
        SELECT
            co.seller_id,
            EXTRACT(ISODOW FROM co.order_date)::integer AS weekday_number,
            COUNT(co.id)::bigint AS sales,
            SUM(co.total_amount)::numeric AS revenue
        FROM current_orders AS co
        GROUP BY
            co.seller_id,
            EXTRACT(ISODOW FROM co.order_date)::integer
    ),

    best_weekday AS (
        SELECT seller_id, weekday_number, sales, revenue
        FROM (
            SELECT
                ws.*,
                ROW_NUMBER() OVER (
                    PARTITION BY ws.seller_id
                    ORDER BY ws.revenue DESC, ws.sales DESC, ws.weekday_number
                ) AS row_number
            FROM weekday_sales AS ws
        ) AS ranked_weekdays
        WHERE row_number = 1
    ),

    hourly_sales AS (
        SELECT
            co.seller_id,
            EXTRACT(HOUR FROM co.order_date::timestamp)::integer AS sale_hour,
            COUNT(co.id)::bigint AS sales,
            SUM(co.total_amount)::numeric AS revenue
        FROM current_orders AS co
        GROUP BY
            co.seller_id,
            EXTRACT(HOUR FROM co.order_date::timestamp)::integer
    ),

    best_hour AS (
        SELECT seller_id, sale_hour, sales, revenue
        FROM (
            SELECT
                hs.*,
                ROW_NUMBER() OVER (
                    PARTITION BY hs.seller_id
                    ORDER BY hs.revenue DESC, hs.sales DESC, hs.sale_hour
                ) AS row_number
            FROM hourly_sales AS hs
        ) AS ranked_hours
        WHERE row_number = 1
    ),

    streak_groups AS (
        SELECT
            ds.seller_id,
            ds.sale_date,
            ds.sale_date
                - (
                    ROW_NUMBER() OVER (
                        PARTITION BY ds.seller_id
                        ORDER BY ds.sale_date
                    )
                )::integer AS streak_group
        FROM daily_sales AS ds
    ),

    streaks AS (
        SELECT
            sg.seller_id,
            sg.streak_group,
            COUNT(*)::bigint AS streak_days
        FROM streak_groups AS sg
        GROUP BY sg.seller_id, sg.streak_group
    ),

    longest_streak AS (
        SELECT
            s.seller_id,
            MAX(s.streak_days)::bigint AS streak_days
        FROM streaks AS s
        GROUP BY s.seller_id
    ),

    evolution AS (
        SELECT
            sb.seller_id,
            COALESCE(psb.gross_revenue, 0)::numeric AS previous_revenue,
            COALESCE(psb.total_sales, 0)::bigint AS previous_sales,
            COALESCE(psb.average_ticket, 0)::numeric AS previous_ticket,
            CASE
                WHEN COALESCE(psb.gross_revenue, 0) = 0
                    THEN CASE WHEN sb.gross_revenue > 0 THEN 100 ELSE 0 END
                ELSE
                    ((sb.gross_revenue - psb.gross_revenue)
                    / psb.gross_revenue) * 100
            END::numeric AS revenue_growth,
            CASE
                WHEN COALESCE(psb.total_sales, 0) = 0
                    THEN CASE WHEN sb.total_sales > 0 THEN 100 ELSE 0 END
                ELSE
                    ((sb.total_sales - psb.total_sales)::numeric
                    / psb.total_sales) * 100
            END::numeric AS sales_growth,
            CASE
                WHEN COALESCE(psb.average_ticket, 0) = 0
                    THEN CASE WHEN sb.average_ticket > 0 THEN 100 ELSE 0 END
                ELSE
                    ((sb.average_ticket - psb.average_ticket)
                    / psb.average_ticket) * 100
            END::numeric AS ticket_growth
        FROM seller_base AS sb
        LEFT JOIN previous_seller_base AS psb
            ON psb.seller_id = sb.seller_id
    ),

    xp_base AS (
        SELECT
            sb.seller_id,
            (
                sb.total_sales * 100
                + FLOOR(sb.gross_revenue)
                + COALESCE(cbs.recurring_clients, 0) * 50
            )::bigint AS xp
        FROM seller_base AS sb
        LEFT JOIN clients_by_seller AS cbs
            ON cbs.seller_id = sb.seller_id
    ),

    gamification AS (
        SELECT
            xb.seller_id,
            xb.xp,
            CASE
                WHEN xb.xp < 1000 THEN 'Bronze'
                WHEN xb.xp < 2500 THEN 'Prata'
                WHEN xb.xp < 5000 THEN 'Ouro'
                WHEN xb.xp < 10000 THEN 'Platina'
                WHEN xb.xp < 20000 THEN 'Diamante'
                ELSE 'Elite'
            END AS level,
            CASE
                WHEN xb.xp < 1000 THEN 'Prata'
                WHEN xb.xp < 2500 THEN 'Ouro'
                WHEN xb.xp < 5000 THEN 'Platina'
                WHEN xb.xp < 10000 THEN 'Diamante'
                WHEN xb.xp < 20000 THEN 'Elite'
                ELSE NULL
            END AS next_level,
            CASE
                WHEN xb.xp < 1000 THEN 1000
                WHEN xb.xp < 2500 THEN 2500
                WHEN xb.xp < 5000 THEN 5000
                WHEN xb.xp < 10000 THEN 10000
                WHEN xb.xp < 20000 THEN 20000
                ELSE xb.xp
            END::bigint AS next_level_xp,
            CASE
                WHEN xb.xp < 1000
                    THEN ROUND(xb.xp::numeric / 1000 * 100, 2)
                WHEN xb.xp < 2500
                    THEN ROUND((xb.xp - 1000)::numeric / 1500 * 100, 2)
                WHEN xb.xp < 5000
                    THEN ROUND((xb.xp - 2500)::numeric / 2500 * 100, 2)
                WHEN xb.xp < 10000
                    THEN ROUND((xb.xp - 5000)::numeric / 5000 * 100, 2)
                WHEN xb.xp < 20000
                    THEN ROUND((xb.xp - 10000)::numeric / 10000 * 100, 2)
                ELSE 100::numeric
            END AS progress_percent
        FROM xp_base AS xb
    ),

    seller_json AS (
        SELECT
            r.seller_id,
            r.gross_revenue,
            jsonb_build_object(
                'seller_id', r.seller_id,
                'name', r.seller_name,
                'ranking', jsonb_build_object(
                    'revenue_position', r.revenue_rank,
                    'sales_position', r.sales_rank,
                    'ticket_position', r.ticket_rank
                ),
                'metrics', jsonb_build_object(
                    'revenue', ROUND(r.gross_revenue, 2),
                    'sales', r.total_sales,
                    'average_ticket', ROUND(r.average_ticket, 2),
                    'highest_sale', ROUND(r.highest_sale, 2),
                    'lowest_sale', ROUND(r.lowest_sale, 2),
                    'total_profit', ROUND(r.total_profit, 2),
                    'average_margin', ROUND(r.average_margin, 2),
                    'first_sale', r.first_sale,
                    'last_sale', r.last_sale,
                    'days_with_sales', r.days_with_sales,
                    'unique_clients', r.unique_clients,
                    'paid_orders', r.paid_orders,
                    'fulfilled_orders', r.fulfilled_orders
                ),
                'comparison', jsonb_build_object(
                    'team_revenue_percent',
                        ROUND(
                            CASE WHEN r.team_revenue = 0 THEN 0
                                 ELSE r.gross_revenue / r.team_revenue * 100
                            END,
                            2
                        ),
                    'team_sales_percent',
                        ROUND(
                            CASE WHEN r.team_sales = 0 THEN 0
                                 ELSE r.total_sales::numeric / r.team_sales * 100
                            END,
                            2
                        ),
                    'difference_to_first',
                        ROUND(r.leader_revenue - r.gross_revenue, 2),
                    'difference_to_seller_above',
                        ROUND(
                            COALESCE(r.revenue_above, r.gross_revenue)
                            - r.gross_revenue,
                            2
                        ),
                    'difference_to_team_average',
                        ROUND(r.gross_revenue - r.team_average_revenue, 2)
                ),
                'timeline', COALESCE(tbs.timeline, '[]'::jsonb),
                'products', COALESCE(pbs.products, '[]'::jsonb),
                'clients', jsonb_build_object(
                    'unique', COALESCE(cbs.unique_clients, 0),
                    'recurring', COALESCE(cbs.recurring_clients, 0),
                    'new', COALESCE(cbs.new_clients, 0)
                ),
                'records', jsonb_build_object(
                    'highest_sale', ROUND(r.highest_sale, 2),
                    'best_day', bd.sale_date,
                    'best_weekday',
                        CASE bw.weekday_number
                            WHEN 1 THEN 'segunda-feira'
                            WHEN 2 THEN 'terça-feira'
                            WHEN 3 THEN 'quarta-feira'
                            WHEN 4 THEN 'quinta-feira'
                            WHEN 5 THEN 'sexta-feira'
                            WHEN 6 THEN 'sábado'
                            WHEN 7 THEN 'domingo'
                            ELSE NULL
                        END,
                    'best_hour',
                        CASE WHEN bh.sale_hour IS NULL THEN NULL
                             ELSE LPAD(bh.sale_hour::text, 2, '0') || ':00'
                        END,
                    'highest_daily_revenue', ROUND(COALESCE(bd.revenue, 0), 2),
                    'longest_sales_streak_days',
                        COALESCE(ls.streak_days, 0)
                ),
                'statistics', jsonb_build_object(
                    'average_ticket', ROUND(r.average_ticket, 2),
                    'daily_average',
                        ROUND(r.gross_revenue / p.period_days, 2),
                    'weekly_average',
                        ROUND(r.gross_revenue * 7 / p.period_days, 2),
                    'monthly_average',
                        ROUND(r.gross_revenue * 30.4375 / p.period_days, 2),
                    'products_sold', COALESCE(pbs.products_sold, 0)
                ),
                'evolution', jsonb_build_object(
                    'previous_period', jsonb_build_object(
                        'start_date', p.previous_start_date,
                        'end_date', p.previous_end_date
                    ),
                    'previous_revenue', ROUND(e.previous_revenue, 2),
                    'previous_sales', e.previous_sales,
                    'previous_ticket', ROUND(e.previous_ticket, 2),
                    'revenue_growth_percent', ROUND(e.revenue_growth, 2),
                    'sales_growth_percent', ROUND(e.sales_growth, 2),
                    'ticket_growth_percent', ROUND(e.ticket_growth, 2)
                ),
                'gamification', jsonb_build_object(
                    'xp', g.xp,
                    'level', g.level,
                    'next_level', g.next_level,
                    'next_level_xp', g.next_level_xp,
                    'progress_to_next_level_percent', g.progress_percent
                ),
                'badges', to_jsonb(
                    array_remove(
                        ARRAY[
                            CASE WHEN r.revenue_rank = 1
                                THEN 'Maior faturamento' END,
                            CASE WHEN r.ticket_rank = 1
                                THEN 'Maior ticket' END,
                            CASE WHEN r.revenue_rank <= 3
                                THEN 'Top 3' END,
                            CASE WHEN r.total_sales > 10
                                THEN 'Mais de 10 vendas' END,
                            CASE WHEN r.average_ticket >
                                (SELECT ts.average_ticket FROM team_summary ts)
                                THEN 'Ticket Premium' END,
                            CASE WHEN r.revenue_rank = 1
                                THEN 'Primeiro lugar' END,
                            CASE WHEN COALESCE(cbs.recurring_clients, 0) > 0
                                THEN 'Cliente recorrente' END,
                            CASE WHEN r.highest_sale >
                                (SELECT ts.average_ticket FROM team_summary ts)
                                * 2
                                THEN 'Grande venda' END
                        ]::text[],
                        NULL
                    )
                ),
                'insights', to_jsonb(
                    array_remove(
                        ARRAY[
                            CASE
                                WHEN r.average_ticket >
                                    (SELECT ts.average_ticket
                                     FROM team_summary ts)
                                THEN
                                    'Seu ticket médio ficou acima da média da equipe.'
                            END,
                            CASE
                                WHEN bw.weekday_number IS NOT NULL
                                THEN
                                    'Seu melhor dia da semana foi '
                                    || CASE bw.weekday_number
                                        WHEN 1 THEN 'segunda-feira'
                                        WHEN 2 THEN 'terça-feira'
                                        WHEN 3 THEN 'quarta-feira'
                                        WHEN 4 THEN 'quinta-feira'
                                        WHEN 5 THEN 'sexta-feira'
                                        WHEN 6 THEN 'sábado'
                                        WHEN 7 THEN 'domingo'
                                    END || '.'
                            END,
                            'Você representa '
                                || ROUND(
                                    CASE WHEN r.team_revenue = 0 THEN 0
                                         ELSE r.gross_revenue
                                            / r.team_revenue * 100
                                    END,
                                    2
                                )::text
                                || '% do faturamento da equipe.',
                            CASE
                                WHEN g.next_level IS NOT NULL
                                THEN 'Faltam aproximadamente '
                                    || CEIL(
                                        (g.next_level_xp - g.xp)::numeric / 100
                                    )::bigint::text
                                    || ' vendas para alcançar o nível '
                                    || g.next_level || '.'
                                ELSE
                                    'Você alcançou o nível máximo Elite.'
                            END,
                            CASE
                                WHEN e.revenue_growth >= 0
                                THEN 'Seu faturamento cresceu '
                                    || ROUND(e.revenue_growth, 2)::text
                                    || '% em relação ao período anterior.'
                                ELSE 'Seu faturamento reduziu '
                                    || ABS(ROUND(e.revenue_growth, 2))::text
                                    || '% em relação ao período anterior.'
                            END
                        ]::text[],
                        NULL
                    )
                )
            ) AS seller_data
        FROM ranked AS r
        CROSS JOIN params AS p
        INNER JOIN evolution AS e
            ON e.seller_id = r.seller_id
        INNER JOIN gamification AS g
            ON g.seller_id = r.seller_id
        LEFT JOIN timeline_by_seller AS tbs
            ON tbs.seller_id = r.seller_id
        LEFT JOIN products_by_seller AS pbs
            ON pbs.seller_id = r.seller_id
        LEFT JOIN clients_by_seller AS cbs
            ON cbs.seller_id = r.seller_id
        LEFT JOIN best_day AS bd
            ON bd.seller_id = r.seller_id
        LEFT JOIN best_weekday AS bw
            ON bw.seller_id = r.seller_id
        LEFT JOIN best_hour AS bh
            ON bh.seller_id = r.seller_id
        LEFT JOIN longest_streak AS ls
            ON ls.seller_id = r.seller_id
    )

    SELECT jsonb_build_object(
        'period', jsonb_build_object(
            'start_date', p.start_date,
            'end_date', p.end_date,
            'days', p.period_days,
            'previous_start_date', p.previous_start_date,
            'previous_end_date', p.previous_end_date
        ),
        'team', jsonb_build_object(
            'revenue', ROUND(ts.gross_revenue, 2),
            'sales', ts.total_sales,
            'average_ticket', ROUND(ts.average_ticket, 2),
            'sellers', ts.seller_count,
            'highest_sale', ROUND(ts.highest_sale, 2),
            'lowest_sale', ROUND(ts.lowest_sale, 2),
            'average_revenue_per_seller',
                ROUND(ts.average_revenue_per_seller, 2)
        ),
        'ranking', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'seller_id', r.seller_id,
                        'name', r.seller_name,
                        'revenue_position', r.revenue_rank,
                        'sales_position', r.sales_rank,
                        'ticket_position', r.ticket_rank,
                        'revenue', ROUND(r.gross_revenue, 2),
                        'sales', r.total_sales,
                        'average_ticket', ROUND(r.average_ticket, 2)
                    )
                    ORDER BY r.revenue_rank, r.seller_id
                )
                FROM ranked AS r
            ),
            '[]'::jsonb
        ),
        'sellers', COALESCE(
            (
                SELECT jsonb_agg(
                    sj.seller_data
                    ORDER BY sj.gross_revenue DESC, sj.seller_id
                )
                FROM seller_json AS sj
            ),
            '[]'::jsonb
        )
    )
    INTO v_result
    FROM params AS p
    CROSS JOIN team_summary AS ts;

    RETURN v_result;
END;
$_$;


--
-- Name: get_sales_dashboard(date, date, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_sales_dashboard(p_start_date date DEFAULT NULL::date, p_end_date date DEFAULT NULL::date, p_search text DEFAULT NULL::text) RETURNS TABLE(id bigint, created_at timestamp with time zone, client_id bigint, full_name text, phone text, status text, subtotal numeric, shipping_value numeric, payment_fee_value numeric, total_amount numeric, include_insurance boolean, insurance_percent numeric, insurance_value numeric, base_amount numeric, payment_type text, payment_status text, paid_at timestamp with time zone, order_tracking_code text, order_tracking_status text, label_printed_at timestamp with time zone, items_count bigint, products jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
begin

  return query

  select
    so.id,
    so.created_at,
    c.id as client_id,
    c.full_name,
    c.phone,
    so.status,
    so.subtotal,
    so.shipping_value,
    so.payment_fee_value,
    so.total_amount,

    p.include_insurance,
    p.insurance_percent,
    p.insurance_value,
    p.base_amount,

    p.payment_type,
    p.payment_status,
    p.paid_at,

    tr.tracking_code as order_tracking_code,
    tr.tracking_status as order_tracking_status,
    tr.label_printed_at,

    count(distinct soi.id)::bigint as items_count,

    coalesce(
      jsonb_agg(
        distinct jsonb_build_object(
          'product_id', pr.id,
          'name', coalesce(pr.public_name, pr.short_name, pr.name),
          'price', soi.unit_price,
          'quantity', soi.quantity,
          'subtotal', soi.total_amount,
          'image_url', pr.image_url,
          'brand', b.name
        )
      ) filter (where pr.id is not null),
      '[]'::jsonb
    ) as products

  from orders.sale_orders so

  join orders.abacatepay_payments p
    on p.sale_order_id = so.id

  join contacts.clients c
    on c.id = so.client_id

  left join orders.sale_order_items soi
    on soi.sale_order_id = so.id

  left join catalog.products pr
    on pr.id = soi.product_id

  left join catalog.brands b
    on b.id = pr.brand_id

  left join lateral (
    select
      sot.tracking_code,
      sot.status as tracking_status,
      sot.label_printed_at
    from orders.sale_order_tracking sot
    where sot.sale_order_id = so.id
    order by sot.id desc
    limit 1
  ) tr on true

  where
    p.payment_status = 'paid'
    and p.processed_at is not null
    and so.status <> 'cancelled'
    and (p_start_date is null or so.created_at::date >= p_start_date)
    and (p_end_date is null or so.created_at::date <= p_end_date)
    and (
      p_search is null
      or trim(p_search) = ''
      or c.full_name ilike '%' || p_search || '%'
      or coalesce(c.phone, '') ilike '%' || p_search || '%'
      or cast(so.id as text) ilike '%' || p_search || '%'
      or coalesce(tr.tracking_code, '') ilike '%' || p_search || '%'
      or coalesce(tr.tracking_status, '') ilike '%' || p_search || '%'
    )

  group by
    so.id,
    c.id,
    p.id,
    tr.tracking_code,
    tr.tracking_status,
    tr.label_printed_at

  order by
    coalesce(p.paid_at, so.created_at) desc;

end;
$$;


--
-- Name: get_sales_scoreboard(date); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_sales_scoreboard(p_reference_date date DEFAULT CURRENT_DATE) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare
  v_cur_start   date;
  v_next_start  date;
  v_prev_start  date;
  v_prev_end    date;
  v_day         int;
  v_days_in_month int;
  v_prev_same_day_end date;

  v_current jsonb;
  v_previous jsonb;
  v_prev_same_day jsonb;
  v_monthly_goal jsonb;
  v_records jsonb;
  v_daily_current jsonb;
  v_daily_previous jsonb;
  v_top_products jsonb;
  v_top_clients jsonb;
  v_streak int;
  v_streak_anchor date;

  v_cur_revenue numeric;
  v_prev_revenue numeric;
  v_prev_sd_revenue numeric;
  v_cur_orders int;
  v_prev_sd_orders int;
begin
  p_reference_date := coalesce(p_reference_date, current_date);

  v_cur_start   := date_trunc('month', p_reference_date)::date;
  v_next_start  := (date_trunc('month', p_reference_date) + interval '1 month')::date;
  v_prev_start  := (date_trunc('month', p_reference_date) - interval '1 month')::date;
  v_prev_end    := v_cur_start - 1;
  v_day         := extract(day from p_reference_date)::int;
  v_days_in_month := extract(day from (v_next_start - 1))::int;
  v_prev_same_day_end := least(v_prev_start + (v_day - 1), v_prev_end);

  -- mês corrente
  select
    jsonb_build_object(
      'revenue', coalesce(sum(ps.total_amount), 0),
      'orders', count(*),
      'avg_ticket', coalesce(round(avg(ps.total_amount), 2), 0),
      'units', coalesce(sum(su.units), 0),
      'unique_clients', count(distinct ps.client_id),
      'new_clients', count(distinct ps.client_id) filter (where fp.first_date >= v_cur_start),
      'shipping_total', coalesce(sum(ps.shipping_value), 0),
      'insurance_total', coalesce(sum(ps.insurance_value), 0),
      'pix_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'pix'), 0),
      'card_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'credit_card'), 0)
    ),
    coalesce(sum(ps.total_amount), 0),
    count(*)
  into v_current, v_cur_revenue, v_cur_orders
  from orders.v_paid_sales ps
  left join (
    select sale_order_id, sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) su on su.sale_order_id = ps.sale_order_id
  left join (
    select client_id, min(sale_date) as first_date
    from orders.v_paid_sales
    group by client_id
  ) fp on fp.client_id = ps.client_id
  where ps.sale_date >= v_cur_start
    and ps.sale_date < v_next_start;

  -- meta mensal
  select jsonb_build_object(
    'id', mg.id,
    'goal_month', mg.goal_month,
    'revenue_goal', mg.revenue_goal,
    'orders_goal', mg.orders_goal,
    'notes', mg.notes,

    'progress_revenue_pct',
      case
        when mg.revenue_goal > 0
          then round(v_cur_revenue / mg.revenue_goal * 100, 1)
        else null
      end,

    'gap_to_goal',
      case
        when mg.revenue_goal > 0
          then greatest(round(mg.revenue_goal - v_cur_revenue, 2), 0)
        else null
      end,

    'goal_beaten',
      case
        when mg.revenue_goal > 0
          then v_cur_revenue >= mg.revenue_goal
        else false
      end,

    'daily_pace_needed_to_goal',
      case
        when mg.revenue_goal > v_cur_revenue
          and (v_days_in_month - v_day) > 0
          then round((mg.revenue_goal - v_cur_revenue) / (v_days_in_month - v_day), 2)
        else 0
      end
  )
  into v_monthly_goal
  from orders.monthly_goals mg
  where mg.goal_month = v_cur_start;

  -- mês anterior fechado
  select
    jsonb_build_object(
      'revenue', coalesce(sum(ps.total_amount), 0),
      'orders', count(*),
      'avg_ticket', coalesce(round(avg(ps.total_amount), 2), 0),
      'units', coalesce(sum(su.units), 0),
      'unique_clients', count(distinct ps.client_id),
      'new_clients', count(distinct ps.client_id) filter (where fp.first_date >= v_prev_start),
      'shipping_total', coalesce(sum(ps.shipping_value), 0),
      'insurance_total', coalesce(sum(ps.insurance_value), 0),
      'pix_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'pix'), 0),
      'card_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'credit_card'), 0)
    ),
    coalesce(sum(ps.total_amount), 0)
  into v_previous, v_prev_revenue
  from orders.v_paid_sales ps
  left join (
    select sale_order_id, sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) su on su.sale_order_id = ps.sale_order_id
  left join (
    select client_id, min(sale_date) as first_date
    from orders.v_paid_sales
    group by client_id
  ) fp on fp.client_id = ps.client_id
  where ps.sale_date >= v_prev_start
    and ps.sale_date <= v_prev_end;

  -- mês anterior até mesmo dia
  select
    jsonb_build_object(
      'revenue', coalesce(sum(total_amount), 0),
      'orders', count(*)
    ),
    coalesce(sum(total_amount), 0),
    count(*)
  into v_prev_same_day, v_prev_sd_revenue, v_prev_sd_orders
  from orders.v_paid_sales
  where sale_date >= v_prev_start
    and sale_date <= v_prev_same_day_end;

  -- recordes
  select jsonb_build_object(
    'best_day', (
      select jsonb_build_object(
        'date', sale_date,
        'revenue', sum(total_amount),
        'orders', count(*)
      )
      from orders.v_paid_sales
      group by sale_date
      order by sum(total_amount) desc
      limit 1
    ),
    'best_month', (
      select jsonb_build_object(
        'month', to_char(date_trunc('month', sale_date), 'YYYY-MM'),
        'revenue', sum(total_amount),
        'orders', count(*)
      )
      from orders.v_paid_sales
      group by date_trunc('month', sale_date)
      order by sum(total_amount) desc
      limit 1
    ),
    'largest_order', (
      select jsonb_build_object(
        'sale_order_id', ps.sale_order_id,
        'client_name', c.full_name,
        'revenue', ps.total_amount,
        'date', ps.sale_date
      )
      from orders.v_paid_sales ps
      join contacts.clients c on c.id = ps.client_id
      order by ps.total_amount desc
      limit 1
    )
  ) into v_records;

  -- streak
  select case
    when exists (
      select 1
      from orders.v_paid_sales
      where sale_date = p_reference_date
    )
    then p_reference_date
    else p_reference_date - 1
  end into v_streak_anchor;

  select count(*)
  into v_streak
  from (
    select
      sale_date,
      row_number() over (order by sale_date desc) as rn
    from (
      select distinct sale_date
      from orders.v_paid_sales
      where sale_date <= v_streak_anchor
    ) d
  ) t
  where t.sale_date = v_streak_anchor - (t.rn - 1)::int;

  -- série diária atual
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', x.day_num,
    'date', x.d,
    'revenue', x.revenue,
    'orders', x.orders,
    'cumulative_revenue', x.cumulative_revenue
  ) order by x.d), '[]'::jsonb)
  into v_daily_current
  from (
    select
      extract(day from gs.d)::int as day_num,
      gs.d,
      coalesce(s.revenue, 0) as revenue,
      coalesce(s.orders, 0) as orders,
      sum(coalesce(s.revenue, 0)) over (order by gs.d) as cumulative_revenue
    from (
      select generate_series(
        v_cur_start,
        least(p_reference_date, v_next_start - 1),
        '1 day'
      )::date as d
    ) gs
    left join (
      select sale_date, sum(total_amount) as revenue, count(*) as orders
      from orders.v_paid_sales
      where sale_date >= v_cur_start
        and sale_date < v_next_start
      group by sale_date
    ) s on s.sale_date = gs.d
  ) x;

  -- série diária anterior
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', x.day_num,
    'date', x.d,
    'revenue', x.revenue,
    'orders', x.orders,
    'cumulative_revenue', x.cumulative_revenue
  ) order by x.d), '[]'::jsonb)
  into v_daily_previous
  from (
    select
      extract(day from gs.d)::int as day_num,
      gs.d,
      coalesce(s.revenue, 0) as revenue,
      coalesce(s.orders, 0) as orders,
      sum(coalesce(s.revenue, 0)) over (order by gs.d) as cumulative_revenue
    from (
      select generate_series(v_prev_start, v_prev_end, '1 day')::date as d
    ) gs
    left join (
      select sale_date, sum(total_amount) as revenue, count(*) as orders
      from orders.v_paid_sales
      where sale_date >= v_prev_start
        and sale_date <= v_prev_end
      group by sale_date
    ) s on s.sale_date = gs.d
  ) x;

  -- top produtos
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', x.product_id,
    'name', x.name,
    'brand', x.brand,
    'image_url', x.image_url,
    'units', x.units,
    'revenue', x.revenue
  ) order by x.revenue desc), '[]'::jsonb)
  into v_top_products
  from (
    select
      pr.id as product_id,
      coalesce(pr.public_name, pr.short_name, pr.name) as name,
      b.name as brand,
      pr.image_url,
      sum(soi.quantity) as units,
      sum(soi.total_amount) as revenue
    from orders.v_paid_sales ps
    join orders.sale_order_items soi on soi.sale_order_id = ps.sale_order_id
    join catalog.products pr on pr.id = soi.product_id
    left join catalog.brands b on b.id = pr.brand_id
    where ps.sale_date >= v_cur_start
      and ps.sale_date < v_next_start
    group by pr.id, coalesce(pr.public_name, pr.short_name, pr.name), b.name, pr.image_url
    order by sum(soi.total_amount) desc
    limit 5
  ) x;

  -- top clientes
  select coalesce(jsonb_agg(jsonb_build_object(
    'client_id', x.client_id,
    'client_name', x.full_name,
    'orders', x.orders,
    'revenue', x.revenue
  ) order by x.revenue desc), '[]'::jsonb)
  into v_top_clients
  from (
    select
      ps.client_id,
      c.full_name,
      count(*) as orders,
      sum(ps.total_amount) as revenue
    from orders.v_paid_sales ps
    join contacts.clients c on c.id = ps.client_id
    where ps.sale_date >= v_cur_start
      and ps.sale_date < v_next_start
    group by ps.client_id, c.full_name
    order by sum(ps.total_amount) desc
    limit 5
  ) x;

  return jsonb_build_object(
    'reference', jsonb_build_object(
      'date', p_reference_date,
      'day_of_month', v_day,
      'days_in_month', v_days_in_month,
      'days_remaining', v_days_in_month - v_day,
      'current_month', to_char(v_cur_start, 'YYYY-MM'),
      'previous_month', to_char(v_prev_start, 'YYYY-MM')
    ),

    'monthly_goal', v_monthly_goal,

    'current_month', v_current,
    'previous_month', v_previous,
    'previous_month_same_day', v_prev_same_day,

    'comparison', jsonb_build_object(
      'same_day_revenue_change_pct',
        case when v_prev_sd_revenue > 0
          then round((v_cur_revenue - v_prev_sd_revenue) / v_prev_sd_revenue * 100, 1)
          else null
        end,

      'same_day_orders_change_pct',
        case when v_prev_sd_orders > 0
          then round((v_cur_orders - v_prev_sd_orders)::numeric / v_prev_sd_orders * 100, 1)
          else null
        end,

      'full_month_revenue_change_pct',
        case when v_prev_revenue > 0
          then round((v_cur_revenue - v_prev_revenue) / v_prev_revenue * 100, 1)
          else null
        end,

      'gap_to_beat_previous_month',
        round(v_prev_revenue - v_cur_revenue, 2),

      'previous_month_beaten',
        v_cur_revenue > v_prev_revenue and v_prev_revenue > 0,

      'pct_of_previous_month',
        case when v_prev_revenue > 0
          then round(v_cur_revenue / v_prev_revenue * 100, 1)
          else null
        end
    ),

    'projection', jsonb_build_object(
      'run_rate_revenue',
        case when v_day > 0
          then round(v_cur_revenue / v_day * v_days_in_month, 2)
          else 0
        end,

      'daily_pace_needed_to_beat_previous',
        case
          when v_days_in_month - v_day > 0
            and v_prev_revenue > v_cur_revenue
          then round((v_prev_revenue - v_cur_revenue) / (v_days_in_month - v_day), 2)
          else 0
        end
    ),

    'records', v_records,
    'streak_days', coalesce(v_streak, 0),

    'daily_series', jsonb_build_object(
      'current', v_daily_current,
      'previous', v_daily_previous
    ),

    'top_products', v_top_products,
    'top_clients', v_top_clients
  );
end;
$$;


--
-- Name: get_shipping_rate_by_city(text, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.get_shipping_rate_by_city(p_city text, p_uf text DEFAULT NULL::text) RETURNS TABLE(city text, shipping_value numeric)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  select sr.city, sr.shipping_value
  from orders.shipping_rates sr
  where lower(unaccent(trim(sr.city))) = lower(unaccent(trim(p_city)))
    and (nullif(trim(p_uf), '') is null or sr.uf = upper(trim(p_uf)))
  order by sr.id desc
  limit 1;
$$;


--
-- Name: has_approved_purchase_by_phone(text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.has_approved_purchase_by_phone(p_phone text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'orders', 'contacts', 'public'
    AS $$
  /*
    Retorna true se o cliente dono do telefone já teve alguma compra aprovada.
    Compra aprovada = mesmo critério da view orders.v_paid_sales
    (pagamento 'paid', processado e pedido não cancelado).

    Chave de comparação do telefone:
    - Brasileiro (10/11 dígitos, com ou sem DDI 55): DDD + últimos 8 dígitos,
      cobrindo com/sem 55 e com/sem nono dígito.
    - Outros (estrangeiros): dígitos exatos.
  */
  WITH input AS (
    SELECT d,
           CASE WHEN length(d) >= 12 AND d LIKE '55%' THEN substring(d FROM 3) ELSE d END AS local
    FROM (SELECT regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') AS d) s
  ),
  k AS (
    SELECT CASE WHEN length(local) IN (10, 11) THEN left(local, 2) || right(local, 8) ELSE d END AS phone_key
    FROM input
    WHERE length(d) >= 8
  )
  SELECT EXISTS (
    SELECT 1
    FROM k
    JOIN contacts.clients c ON true
    CROSS JOIN LATERAL (
      SELECT regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') AS d
    ) cd
    CROSS JOIN LATERAL (
      SELECT CASE WHEN length(cd.d) >= 12 AND cd.d LIKE '55%' THEN substring(cd.d FROM 3) ELSE cd.d END AS local
    ) cl
    JOIN orders.v_paid_sales v ON v.client_id = c.id
    WHERE (CASE WHEN length(cl.local) IN (10, 11) THEN left(cl.local, 2) || right(cl.local, 8) ELSE cd.d END) = k.phone_key
  );
$$;


--
-- Name: list_abacatepay_shipping_products_to_create(); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.list_abacatepay_shipping_products_to_create() RETURNS TABLE(shipping_value numeric, external_id text, name text, price_cents integer, currency text)
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select distinct
    sr.shipping_value,
    'shipping-' || ceil((sr.shipping_value * 100) * 1.08)::integer::text as external_id,
    'Frete' as name,
    ceil((sr.shipping_value * 100) * 1.08)::integer as price_cents,
    'BRL' as currency
  from orders.shipping_rates sr
  left join catalog.abacatepay_shipping_products asp
    on asp.price_cents = ceil((sr.shipping_value * 100) * 1.08)::integer
   and asp.is_current = true
  where sr.shipping_value > 0
    and asp.id is null
  order by sr.shipping_value;
$$;


--
-- Name: prepare_abacatepay_payment(jsonb, text); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.prepare_abacatepay_payment(p_payload jsonb, p_payment_type text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  v_client_id bigint;
  v_phone text;
  v_sale_order_id bigint;
  v_external_id text;

  v_seller_id bigint;
  v_seller_user_id uuid;

  v_items jsonb;
  v_item jsonb;

  v_product_id bigint;
  v_quantity numeric;
  v_unit_price numeric;

  v_subtotal numeric := 0;
  v_shipping_value numeric := 0;
  v_payment_fee_value numeric := 0;
  v_total_amount numeric := 0;

  v_payment_id bigint;
  v_method text;

  v_include_insurance boolean := false;
  v_insurance_percent numeric := 15;
  v_insurance_value numeric := 0;

  v_include_discount boolean := false;
  v_discount_type text;
  v_coupon_discount_kind text;
  v_coupon_code text;
  v_coupon_discount_value numeric := 0;
  v_coupon_discount_amount numeric := 0;

  v_base_before_insurance numeric := 0;
  v_discount_base numeric := 0;
begin
  if p_payload is null then
    raise exception 'p_payload é obrigatório';
  end if;

  if p_payment_type not in ('pix', 'credit_card') then
    raise exception 'payment_type inválido: %', p_payment_type;
  end if;

  v_method := case
    when p_payment_type = 'credit_card' then 'CARD'
    else 'PIX'
  end;

  v_client_id := nullif(p_payload #>> '{flow,address,client_id}', '')::bigint;

  v_phone := regexp_replace(
    coalesce(p_payload #>> '{user,sender}', ''),
    '\D',
    '',
    'g'
  );

  v_seller_user_id := nullif(p_payload #>> '{user,seller_id}', '')::uuid;

  if v_seller_user_id is not null then
    select s.id
      into v_seller_id
    from contacts.sellers s
    where s.user_id = v_seller_user_id
      and s.is_active = true
    limit 1;
  end if;

  v_shipping_value := coalesce(
    nullif(p_payload #>> '{flow,delivery_cost}', '')::numeric,
    nullif(p_payload #>> '{input,body,shipping_value}', '')::numeric,
    nullif(p_payload #>> '{input,body,0,shipping_value}', '')::numeric,
    0
  );

  v_include_insurance :=
    lower(coalesce(
      p_payload #>> '{flow,data,include_insurance}',
      p_payload #>> '{user,include_insurance}',
      p_payload #>> '{input,body,include_insurance}',
      p_payload #>> '{input,body,0,include_insurance}',
      'false'
    )) = 'true';

  v_include_discount :=
    lower(coalesce(
      p_payload #>> '{flow,data,include_discount}',
      p_payload #>> '{user,include_discount}',
      p_payload #>> '{input,body,include_discount}',
      p_payload #>> '{input,body,0,include_discount}',
      'false'
    )) = 'true';

  if v_include_discount then
    v_discount_type := lower(trim(coalesce(
      p_payload #>> '{flow,data,discount_type}',
      p_payload #>> '{user,discount_type}',
      p_payload #>> '{input,body,discount_type}',
      p_payload #>> '{input,body,0,discount_type}',
      ''
    )));

    v_coupon_code := nullif(coalesce(
      p_payload #>> '{flow,data,coupon_code}',
      p_payload #>> '{user,coupon_code}',
      p_payload #>> '{input,body,coupon_code}',
      p_payload #>> '{input,body,0,coupon_code}',
      ''
    ), '');

    v_coupon_discount_value := coalesce(
      nullif(p_payload #>> '{flow,data,discount_value}', '')::numeric,
      nullif(p_payload #>> '{user,discount_value}', '')::numeric,
      nullif(p_payload #>> '{input,body,discount_value}', '')::numeric,
      nullif(p_payload #>> '{input,body,0,discount_value}', '')::numeric,
      0
    );

    if v_discount_type not in ('fixed', 'percentage') then
      raise exception 'discount_type inválido: %', v_discount_type;
    end if;

    if v_coupon_discount_value <= 0 then
      raise exception 'discount_value inválido: %', v_coupon_discount_value;
    end if;

    v_coupon_discount_kind := case
      when v_discount_type = 'fixed' then 'FIXED'
      when v_discount_type = 'percentage' then 'PERCENTAGE'
      else null
    end;
  else
    v_discount_type := null;
    v_coupon_code := null;
    v_coupon_discount_kind := null;
    v_coupon_discount_value := 0;
    v_coupon_discount_amount := 0;
  end if;

  v_items := p_payload #> '{flow,data,items}';

  if v_items is null or jsonb_typeof(v_items) <> 'array' then
    raise exception 'flow.data.items precisa ser um array';
  end if;

  if jsonb_array_length(v_items) = 0 then
    raise exception 'flow.data.items está vazio';
  end if;

  if v_client_id is null then
    select c.id
      into v_client_id
    from contacts.clients c
    where regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = v_phone
    limit 1;
  end if;

  if v_client_id is null then
    raise exception 'Cliente não encontrado pelo client_id ou telefone %', v_phone;
  end if;

  insert into orders.sale_orders (
    client_id,
    seller_id,
    status,
    notes,
    subtotal,
    discount,
    shipping_value,
    payment_fee_value,
    total_amount,
    coupon_code,
    coupon_discount_kind,
    coupon_discount_value,
    coupon_discount_amount
  )
  values (
    v_client_id,
    v_seller_id,
    'orcamento',
    'Pedido criado via WhatsApp/AbacatePay',
    0,
    0,
    0,
    0,
    0,
    null,
    null,
    0,
    0
  )
  returning id into v_sale_order_id;

  for v_item in
    select value
    from jsonb_array_elements(v_items)
  loop
    v_product_id := nullif(v_item ->> 'productRetailerId', '')::bigint;
    v_quantity := coalesce(nullif(v_item ->> 'quantity', '')::numeric, 1);

    if v_product_id is null then
      raise exception 'Item sem productRetailerId: %', v_item;
    end if;

    if v_quantity <= 0 then
      raise exception 'Quantidade inválida para produto %: %', v_product_id, v_quantity;
    end if;

    select p.sale_price
      into v_unit_price
    from catalog.products p
    where p.id = v_product_id
      and p.is_active = true
      and p.is_deleted = false;

    if v_unit_price is null then
      raise exception 'Produto % não encontrado ou inativo', v_product_id;
    end if;

    if v_unit_price <= 0 then
      raise exception 'Produto % está com preço inválido: %', v_product_id, v_unit_price;
    end if;

    insert into orders.sale_order_items (
      sale_order_id,
      product_id,
      quantity,
      unit_price,
      seller_id,
      subtotal,
      discount,
      total_amount
    )
    values (
      v_sale_order_id,
      v_product_id,
      v_quantity,
      v_unit_price,
      v_seller_id,
      v_quantity * v_unit_price,
      0,
      v_quantity * v_unit_price
    );

    v_subtotal := v_subtotal + (v_quantity * v_unit_price);
  end loop;

  v_base_before_insurance := round(v_subtotal + v_shipping_value, 2);

  v_insurance_value := case
    when v_include_insurance then round(v_base_before_insurance * (v_insurance_percent / 100), 2)
    else 0
  end;

  v_discount_base := round(v_base_before_insurance + v_insurance_value, 2);

  if v_include_discount then
    v_coupon_discount_amount := case
      when v_discount_type = 'percentage' then round(v_discount_base * (v_coupon_discount_value / 100), 2)
      when v_discount_type = 'fixed' then round(v_coupon_discount_value, 2)
      else 0
    end;

    v_coupon_discount_amount := least(v_coupon_discount_amount, v_discount_base);
  else
    v_coupon_discount_amount := 0;
  end if;

  if p_payment_type = 'pix' then
    v_payment_fee_value := 0;
    v_total_amount := round(v_discount_base - v_coupon_discount_amount, 2);
  else
    v_payment_fee_value := 0;
    v_total_amount := round(v_subtotal + v_shipping_value, 2);
  end if;

  v_external_id := 'sale-order-' || v_sale_order_id::text || '-' || p_payment_type;

  update orders.sale_orders
  set
    subtotal = v_subtotal,
    shipping_value = v_shipping_value,
    payment_fee_value = v_payment_fee_value,
    total_amount = v_total_amount,
    discount = case when p_payment_type = 'pix' then v_coupon_discount_amount else 0 end,
    coupon_code = case when p_payment_type = 'pix' then v_coupon_code else null end,
    coupon_discount_kind = case when p_payment_type = 'pix' then v_coupon_discount_kind else null end,
    coupon_discount_value = case when p_payment_type = 'pix' then v_coupon_discount_value else 0 end,
    coupon_discount_amount = case when p_payment_type = 'pix' then v_coupon_discount_amount else 0 end,
    updated_at = now()
  where id = v_sale_order_id;

  insert into orders.abacatepay_payments (
    sale_order_id,
    external_id,
    payment_method,
    payment_type,
    status,
    payment_status,
    subtotal,
    shipping_value,
    fee_value,
    total_amount,
    abacate_items,
    request_payload,
    include_insurance,
    insurance_percent,
    insurance_value,
    base_amount
  )
  values (
    v_sale_order_id,
    v_external_id,
    p_payment_type,
    p_payment_type,
    'pending',
    'pending',
    v_subtotal,
    v_shipping_value,
    v_payment_fee_value,
    v_total_amount,
    null,
    p_payload,
    case when p_payment_type = 'pix' then v_include_insurance else false end,
    case when p_payment_type = 'pix' and v_include_insurance then v_insurance_percent else 0 end,
    case when p_payment_type = 'pix' then v_insurance_value else 0 end,
    case
      when p_payment_type = 'pix' then round(v_discount_base - v_coupon_discount_amount, 2)
      else round(v_subtotal + v_shipping_value, 2)
    end
  )
  returning id into v_payment_id;

  return jsonb_build_object(
    'success', true,
    'sale_order_id', v_sale_order_id,
    'payment_id', v_payment_id,
    'client_id', v_client_id,
    'seller_id', v_seller_id,
    'seller_user_id', v_seller_user_id,
    'payment_type', p_payment_type,
    'method', v_method,
    'external_id', v_external_id,
    'subtotal', v_subtotal,
    'shipping_value', v_shipping_value,
    'include_insurance', case when p_payment_type = 'pix' then v_include_insurance else false end,
    'insurance_percent', case when p_payment_type = 'pix' and v_include_insurance then v_insurance_percent else 0 end,
    'insurance_value', case when p_payment_type = 'pix' then v_insurance_value else 0 end,
    'include_discount', case when p_payment_type = 'pix' then v_include_discount else false end,
    'coupon_code', case when p_payment_type = 'pix' then v_coupon_code else null end,
    'coupon_discount_kind', case when p_payment_type = 'pix' then v_coupon_discount_kind else null end,
    'coupon_discount_value', case when p_payment_type = 'pix' then v_coupon_discount_value else 0 end,
    'coupon_discount_amount', case when p_payment_type = 'pix' then v_coupon_discount_amount else 0 end,
    'discount_base', case when p_payment_type = 'pix' then v_discount_base else 0 end,
    'discount_amount', case when p_payment_type = 'pix' then v_coupon_discount_amount else 0 end,
    'payment_fee_value', v_payment_fee_value,
    'total_amount', v_total_amount,
    'amount_cents', round(v_total_amount * 100)::integer,
    'needs_shipping_product', false,
    'abacate_items', null,
    'abacate_payload', case
      when p_payment_type = 'pix' then
        jsonb_strip_nulls(
          jsonb_build_object(
            'method', 'PIX',
            'data', jsonb_build_object(
              'amount', round(v_total_amount * 100)::integer,
              'description', 'Pedido ' || v_sale_order_id::text,
              'expiresIn', 3600,
              'externalId', v_external_id,
              'metadata', jsonb_build_object(
                'sale_order_id', v_sale_order_id,
                'payment_id', v_payment_id,
                'client_id', v_client_id,
                'seller_id', v_seller_id,
                'seller_user_id', v_seller_user_id,
                'payment_type', p_payment_type,
                'subtotal', v_subtotal,
                'shipping_value', v_shipping_value,
                'include_insurance', v_include_insurance,
                'insurance_percent', case when v_include_insurance then v_insurance_percent else 0 end,
                'insurance_value', v_insurance_value,
                'include_discount', v_include_discount,
                'coupon_code', v_coupon_code,
                'coupon_discount_kind', v_coupon_discount_kind,
                'coupon_discount_value', v_coupon_discount_value,
                'coupon_discount_amount', v_coupon_discount_amount,
                'discount_base', v_discount_base,
                'discount_amount', v_coupon_discount_amount,
                'payment_fee_value', v_payment_fee_value,
                'total_amount', v_total_amount,
                'amount_cents', round(v_total_amount * 100)::integer
              )
            )
          )
        )
      else
        jsonb_strip_nulls(
          jsonb_build_object(
            'externalId', v_external_id,
            'methods', jsonb_build_array(v_method),
            'items', jsonb_build_array(),
            'metadata', jsonb_build_object(
              'sale_order_id', v_sale_order_id,
              'payment_id', v_payment_id,
              'client_id', v_client_id,
              'seller_id', v_seller_id,
              'seller_user_id', v_seller_user_id,
              'payment_type', p_payment_type,
              'subtotal', v_subtotal,
              'shipping_value', v_shipping_value,
              'payment_fee_value', v_payment_fee_value,
              'total_amount', v_total_amount
            ),
            'card', jsonb_build_object('maxInstallments', 10)
          )
        )
    end
  );
end;
$$;


--
-- Name: process_abacatepay_webhook(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.process_abacatepay_webhook(p_payload jsonb) RETURNS jsonb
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
    select processed
      into v_already_processed
    from orders.abacatepay_webhook_events
    where webhook_event_id = v_webhook_event_id;

    return jsonb_build_object(
      'success', true,
      'duplicate', true,
      'already_processed', coalesce(v_already_processed, false),
      'webhook_event_id', v_webhook_event_id
    );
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


--
-- Name: register_manual_sale(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.register_manual_sale(payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'orders', 'contacts', 'catalog', 'inventory'
    AS $_$
declare
    v_now timestamptz := clock_timestamp();

    ---------------------------------------------------------------------------
    -- PAYLOAD
    ---------------------------------------------------------------------------
    v_header_client_id bigint;
    v_client_id bigint;
    v_user_id uuid;
    v_user_phone text;
    v_catalog_id text;
    v_products jsonb;

    v_include_insurance boolean;
    v_insurance_base_value numeric;
    v_insurance_value numeric;
    v_insurance_rate numeric;
    v_expected_insurance numeric;

    v_include_discount boolean;
    v_discount_type text;
    v_discount_input numeric;
    v_discount_amount numeric := 0;

    v_idempotency_key text;
    v_external_id text;

    ---------------------------------------------------------------------------
    -- VENDA
    ---------------------------------------------------------------------------
    v_seller_id bigint;
    v_sale_order_id bigint;
    v_payment_id bigint;
    v_existing_sale_order_id bigint;

    v_subtotal numeric := 0;
    v_total_cost numeric := 0;
    v_total_amount numeric := 0;
    v_total_profit numeric := 0;
    v_margin_percent numeric := 0;

    ---------------------------------------------------------------------------
    -- PRODUTOS
    ---------------------------------------------------------------------------
    v_product_id bigint;
    v_quantity numeric;
    v_available_stock numeric;

    v_unit_price numeric;
    v_unit_cost numeric;

    v_item_subtotal numeric;
    v_item_total_cost numeric;
    v_item_discount numeric;
    v_item_total_amount numeric;
    v_item_profit numeric;
    v_item_margin numeric;

    v_items jsonb := '[]'::jsonb;
    v_item jsonb;

    v_duplicate_product_id bigint;

    ---------------------------------------------------------------------------
    -- ERROS
    ---------------------------------------------------------------------------
    v_error_message text;
    v_error_code text;
begin
    ---------------------------------------------------------------------------
    -- VALIDAR PAYLOAD
    ---------------------------------------------------------------------------
    if payload is null
       or jsonb_typeof(payload) <> 'object' then
        raise exception
            'VALIDATION_ERROR: Payload JSON inválido.';
    end if;

    begin
        v_header_client_id :=
            nullif(payload->>'header_client_id', '')::bigint;

        v_client_id :=
            nullif(payload->>'client_id', '')::bigint;

        v_user_id :=
            nullif(payload->>'user_id', '')::uuid;

        v_user_phone :=
            nullif(trim(payload->>'user_phone'), '');

        v_catalog_id :=
            nullif(trim(payload->>'catalog_id'), '');

        v_products :=
            coalesce(payload->'products', '[]'::jsonb);

        v_include_insurance :=
            coalesce(
                nullif(payload->>'include_insurance', '')::boolean,
                false
            );

        v_insurance_base_value :=
            round(
                coalesce(
                    nullif(payload->>'insurance_base_value', '')::numeric,
                    0
                ),
                2
            );

        v_insurance_value :=
            round(
                coalesce(
                    nullif(payload->>'insurance_value', '')::numeric,
                    0
                ),
                2
            );

        v_insurance_rate :=
            coalesce(
                nullif(payload->>'insurance_rate', '')::numeric,
                15
            );

        v_include_discount :=
            coalesce(
                nullif(payload->>'include_discount', '')::boolean,
                false
            );

        v_discount_type :=
            lower(
                coalesce(
                    nullif(trim(payload->>'discount_type'), ''),
                    'fixed'
                )
            );

        v_discount_input :=
            coalesce(
                nullif(payload->>'discount_value', '')::numeric,
                0
            );

        v_idempotency_key :=
            nullif(trim(payload->>'idempotency_key'), '');

    exception
        when invalid_text_representation then
            raise exception
                'VALIDATION_ERROR: Um ou mais campos possuem formato inválido.';

        when numeric_value_out_of_range then
            raise exception
                'VALIDATION_ERROR: Um ou mais valores numéricos estão fora do limite.';
    end;

    ---------------------------------------------------------------------------
    -- VALIDAR CLIENTE
    ---------------------------------------------------------------------------
    if v_header_client_id is null
       or v_header_client_id <= 0 then
        raise exception
            'VALIDATION_ERROR: header_client_id é obrigatório.';
    end if;

    if v_client_id is null
       or v_client_id <= 0 then
        raise exception
            'VALIDATION_ERROR: client_id é obrigatório.';
    end if;

    if v_header_client_id <> v_client_id then
        raise exception
            'UNAUTHORIZED: header_client_id é diferente de client_id.';
    end if;

    if v_user_id is null then
        raise exception
            'UNAUTHORIZED: user_id do vendedor é obrigatório.';
    end if;

    if not exists (
        select 1
        from contacts.clients c
        where c.id = v_client_id
          and c.is_active = true
    ) then
        raise exception
            'VALIDATION_ERROR: Cliente não encontrado ou inativo.';
    end if;

    ---------------------------------------------------------------------------
    -- LOCALIZAR VENDEDOR
    ---------------------------------------------------------------------------
    select s.id
      into v_seller_id
      from contacts.sellers s
     where s.user_id = v_user_id
       and s.is_active = true
     limit 1;

    if v_seller_id is null then
        raise exception
            'UNAUTHORIZED: Vendedor não encontrado ou inativo.';
    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR TELEFONE DO VENDEDOR
    ---------------------------------------------------------------------------
    if v_user_phone is not null
       and exists (
            select 1
            from contacts.sellers s
            where s.id = v_seller_id
              and nullif(trim(s.phone), '') is not null
       )
       and not exists (
            select 1
            from contacts.sellers s
            where s.id = v_seller_id
              and regexp_replace(
                    coalesce(s.phone, ''),
                    '[^0-9]',
                    '',
                    'g'
                  ) = regexp_replace(
                    v_user_phone,
                    '[^0-9]',
                    '',
                    'g'
                  )
       ) then
        raise exception
            'UNAUTHORIZED: Telefone não corresponde ao vendedor.';
    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR ARRAY DE PRODUTOS
    ---------------------------------------------------------------------------
    if jsonb_typeof(v_products) <> 'array'
       or jsonb_array_length(v_products) = 0 then
        raise exception
            'VALIDATION_ERROR: Informe ao menos um produto.';
    end if;

    if exists (
        select 1
        from jsonb_array_elements(v_products) as product_item
        where jsonb_typeof(product_item) <> 'object'
           or not (product_item ? 'id')
           or not (product_item ? 'quantity')
           or coalesce(product_item->>'id', '') !~ '^[0-9]+$'
           or coalesce(product_item->>'quantity', '')
                !~ '^[0-9]+([.][0]+)?$'
           or (product_item->>'id')::numeric <= 0
           or (product_item->>'quantity')::numeric <= 0
           or trunc((product_item->>'quantity')::numeric)
                <> (product_item->>'quantity')::numeric
    ) then
        raise exception
            'VALIDATION_ERROR: Cada produto deve possuir id válido e quantidade inteira maior que zero.';
    end if;

    ---------------------------------------------------------------------------
    -- IMPEDIR PRODUTOS REPETIDOS
    ---------------------------------------------------------------------------
    select repeated.product_id
      into v_duplicate_product_id
      from (
          select
              (product_item->>'id')::bigint as product_id
          from jsonb_array_elements(v_products) as product_item
          group by (product_item->>'id')::bigint
          having count(*) > 1
      ) as repeated
     limit 1;

    if v_duplicate_product_id is not null then
        raise exception
            'VALIDATION_ERROR: Produto % informado mais de uma vez.',
            v_duplicate_product_id;
    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR TIPO DE MOVIMENTO DE SAÍDA
    ---------------------------------------------------------------------------
    if not exists (
        select 1
        from inventory.movement_types mt
        where mt.id = 2
          and mt.operation = 'out'
    ) then
        raise exception
            'VALIDATION_ERROR: movement_type_id 2 não existe ou não representa uma saída.';
    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR SEGURO
    ---------------------------------------------------------------------------
    if v_include_insurance then
        if v_insurance_base_value <= 0 then
            raise exception
                'INVALID_INSURANCE: insurance_base_value deve ser maior que zero.';
        end if;

        if v_insurance_rate <> 15 then
            raise exception
                'INVALID_INSURANCE: insurance_rate deve ser exatamente 15.';
        end if;

        v_expected_insurance :=
            round(v_insurance_base_value * 0.15, 2);

        if v_insurance_value <> v_expected_insurance then
            raise exception
                'INVALID_INSURANCE: insurance_value deve ser exatamente %.',
                v_expected_insurance;
        end if;
    else
        v_insurance_base_value := 0;
        v_insurance_value := 0;
        v_insurance_rate := 0;
    end if;

    ---------------------------------------------------------------------------
    -- IDEMPOTÊNCIA
    ---------------------------------------------------------------------------
    if v_idempotency_key is not null then
        v_external_id :=
            'manual-sale:' ||
            v_client_id::text ||
            ':' ||
            v_idempotency_key;

        perform pg_advisory_xact_lock(
            hashtextextended(v_external_id, 0)
        );

        select ap.sale_order_id
          into v_existing_sale_order_id
          from orders.abacatepay_payments ap
         where ap.external_id = v_external_id
         limit 1;

        if v_existing_sale_order_id is not null then
            return (
                select jsonb_build_object(
                    'sale_order_id',
                        so.id,

                    'status',
                        so.status,

                    'payment_id',
                        ap.id,

                    'payment_type',
                        ap.payment_method,

                    'client_id',
                        so.client_id,

                    'seller_id',
                        so.seller_id,

                    'seller_user_id',
                        seller.user_id,

                    'subtotal',
                        round(coalesce(so.subtotal, 0), 2),

                    'discount_value',
                        round(coalesce(so.discount, 0), 2),

                    'shipping_value',
                        round(coalesce(so.shipping_value, 0), 2),

                    'insurance_base_value',
                        round(coalesce(ap.base_amount, 0), 2),

                    'insurance_rate',
                        round(coalesce(ap.insurance_percent, 0), 2),

                    'insurance_value',
                        round(coalesce(ap.insurance_value, 0), 2),

                    'total_amount',
                        round(coalesce(so.total_amount, 0), 2),

                    'items',
                        coalesce(
                            (
                                select jsonb_agg(
                                    jsonb_build_object(
                                        'product_id',
                                            soi.product_id,

                                        'quantity',
                                            soi.quantity,

                                        'unit_price',
                                            round(soi.unit_price, 2),

                                        'subtotal',
                                            round(soi.subtotal, 2),

                                        'total_price',
                                            round(soi.total_price, 2)
                                    )
                                    order by soi.id
                                )
                                from orders.sale_order_items soi
                                where soi.sale_order_id = so.id
                            ),
                            '[]'::jsonb
                        ),

                    'created_at',
                        so.created_at,

                    'idempotent',
                        true
                )
                from orders.sale_orders so
                join contacts.sellers seller
                  on seller.id = so.seller_id
                join orders.abacatepay_payments ap
                  on ap.sale_order_id = so.id
                where so.id = v_existing_sale_order_id
                  and ap.external_id = v_external_id
                limit 1
            );
        end if;
    else
        v_external_id :=
            'manual-sale:auto:' ||
            v_client_id::text ||
            ':' ||
            md5(
                v_user_id::text ||
                v_now::text ||
                txid_current()::text ||
                random()::text
            );
    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR, BLOQUEAR E SOMAR PRODUTOS
    ---------------------------------------------------------------------------
    for v_product_id, v_quantity in
        select
            (product_item->>'id')::bigint,
            (product_item->>'quantity')::numeric
        from jsonb_array_elements(v_products) as product_item
        order by (product_item->>'id')::bigint
    loop
        select
            sb.quantity,
            round(p.sale_price, 2),
            round(p.cost_price, 2)
          into
            v_available_stock,
            v_unit_price,
            v_unit_cost
          from catalog.products p
          join inventory.stock_balances sb
            on sb.product_id = p.id
         where p.id = v_product_id
           and p.is_active = true
           and p.is_deleted = false
           and p.is_service = false
         for update of sb;

        if not found then
            if exists (
                select 1
                from catalog.products p
                where p.id = v_product_id
            ) then
                raise exception
                    'VALIDATION_ERROR: Produto % está inativo, excluído, é serviço ou não possui saldo.',
                    v_product_id;
            end if;

            raise exception
                'VALIDATION_ERROR: Produto % não encontrado.',
                v_product_id;
        end if;

        if v_unit_price is null
           or v_unit_price <= 0 then
            raise exception
                'VALIDATION_ERROR: Produto % possui preço de venda inválido.',
                v_product_id;
        end if;

        v_unit_cost := coalesce(v_unit_cost, 0);

        if v_available_stock < v_quantity then
            raise exception
                'OUT_OF_STOCK: Estoque insuficiente para o produto %. Disponível: %. Solicitado: %.',
                v_product_id,
                v_available_stock,
                v_quantity;
        end if;

        v_item_subtotal :=
            round(v_unit_price * v_quantity, 2);

        v_item_total_cost :=
            round(v_unit_cost * v_quantity, 2);

        v_subtotal :=
            round(v_subtotal + v_item_subtotal, 2);

        v_total_cost :=
            round(v_total_cost + v_item_total_cost, 2);

        v_items :=
            v_items ||
            jsonb_build_array(
                jsonb_build_object(
                    'product_id',
                        v_product_id,

                    'quantity',
                        v_quantity,

                    'unit_price',
                        v_unit_price,

                    'unit_cost',
                        v_unit_cost,

                    'subtotal',
                        v_item_subtotal,

                    'total_cost',
                        v_item_total_cost
                )
            );
    end loop;

    if v_subtotal <= 0 then
        raise exception
            'VALIDATION_ERROR: Subtotal deve ser maior que zero.';
    end if;

    ---------------------------------------------------------------------------
    -- CALCULAR DESCONTO
    ---------------------------------------------------------------------------
    if v_include_discount then
        if v_discount_input < 0 then
            raise exception
                'INVALID_DISCOUNT: Desconto não pode ser negativo.';
        end if;

        case v_discount_type
            when 'fixed' then
                v_discount_amount :=
                    round(v_discount_input, 2);

            when 'percentage' then
                if v_discount_input >= 100 then
                    raise exception
                        'INVALID_DISCOUNT: Percentual deve ser menor que 100.';
                end if;

                v_discount_amount :=
                    round(
                        v_subtotal * v_discount_input / 100,
                        2
                    );

            when 'percentual' then
                if v_discount_input >= 100 then
                    raise exception
                        'INVALID_DISCOUNT: Percentual deve ser menor que 100.';
                end if;

                v_discount_amount :=
                    round(
                        v_subtotal * v_discount_input / 100,
                        2
                    );

            else
                raise exception
                    'INVALID_DISCOUNT: discount_type deve ser fixed ou percentage.';
        end case;

        if v_discount_amount >= v_subtotal then
            raise exception
                'INVALID_DISCOUNT: Desconto deve ser menor que o subtotal.';
        end if;
    else
        v_discount_amount := 0;
    end if;

    ---------------------------------------------------------------------------
    -- TOTAIS DA VENDA
    ---------------------------------------------------------------------------
    v_total_amount :=
        round(v_subtotal - v_discount_amount, 2);

    v_total_profit :=
        round(v_total_amount - v_total_cost, 2);

    v_margin_percent :=
        case
            when v_total_amount > 0 then
                round(
                    v_total_profit /
                    v_total_amount *
                    100,
                    4
                )
            else 0
        end;

    ---------------------------------------------------------------------------
    -- CRIAR PEDIDO
    ---------------------------------------------------------------------------
    insert into orders.sale_orders (
        client_id,
        seller_id,
        order_date,
        status,
        notes,
        total_cost,
        subtotal,
        discount,
        total_amount,
        total_profit,
        margin_percent,
        shipping_value,
        payment_fee_value,
        coupon_code,
        coupon_discount_kind,
        coupon_discount_value,
        coupon_discount_amount,
        created_at,
        updated_at
    )
    values (
        v_client_id,
        v_seller_id,
        current_date,
        'paid',

        concat_ws(
            ' | ',
            'Venda manual presencial',

            case
                when v_catalog_id is not null
                    then 'Catálogo: ' || v_catalog_id
            end,

            'Pagamento: Dinheiro'
        ),

        v_total_cost,
        v_subtotal,
        v_discount_amount,
        v_total_amount,
        v_total_profit,
        v_margin_percent,
        0,
        0,
        null,

        case
            when v_include_discount
             and v_discount_type = 'fixed'
                then 'FIXED'

            when v_include_discount
                then 'PERCENTAGE'

            else null
        end,

        case
            when v_include_discount
                then round(v_discount_input, 2)
            else 0
        end,

        v_discount_amount,
        v_now,
        v_now
    )
    returning id
    into v_sale_order_id;

    ---------------------------------------------------------------------------
    -- CRIAR ITENS, BAIXAR ESTOQUE E REGISTRAR MOVIMENTAÇÃO
    ---------------------------------------------------------------------------
    for v_item in
        select value
        from jsonb_array_elements(v_items)
    loop
        v_product_id :=
            (v_item->>'product_id')::bigint;

        v_quantity :=
            (v_item->>'quantity')::numeric;

        v_unit_price :=
            (v_item->>'unit_price')::numeric;

        v_unit_cost :=
            (v_item->>'unit_cost')::numeric;

        v_item_subtotal :=
            (v_item->>'subtotal')::numeric;

        v_item_total_cost :=
            (v_item->>'total_cost')::numeric;

        v_item_discount :=
            case
                when v_subtotal > 0 then
                    round(
                        v_discount_amount *
                        v_item_subtotal /
                        v_subtotal,
                        2
                    )
                else 0
            end;

        v_item_total_amount :=
            round(v_item_subtotal - v_item_discount, 2);

        v_item_profit :=
            round(v_item_total_amount - v_item_total_cost, 2);

        v_item_margin :=
            case
                when v_item_total_amount > 0 then
                    round(
                        v_item_profit /
                        v_item_total_amount *
                        100,
                        4
                    )
                else 0
            end;

        /*
         * total_price NÃO é informado.
         *
         * O PostgreSQL calcula automaticamente:
         * total_price = quantity * unit_price
         */
        insert into orders.sale_order_items (
            sale_order_id,
            product_id,
            quantity,
            unit_price,
            created_at,
            unit_cost,
            seller_id,
            margin_value,
            total_cost,
            subtotal,
            discount,
            total_amount,
            total_profit,
            margin_percent
        )
        values (
            v_sale_order_id,
            v_product_id,
            v_quantity,
            v_unit_price,
            v_now,
            v_unit_cost,
            v_seller_id,
            v_item_profit,
            v_item_total_cost,
            v_item_subtotal,
            v_item_discount,
            v_item_total_amount,
            v_item_profit,
            v_item_margin
        );

        update inventory.stock_balances
           set quantity = quantity - v_quantity,
               updated_at = v_now
         where product_id = v_product_id
           and quantity >= v_quantity;

        if not found then
            raise exception
                'OUT_OF_STOCK: Falha ao baixar estoque do produto %.',
                v_product_id;
        end if;

        insert into inventory.stock_movements (
            product_id,
            movement_type_id,
            reference_id,
            reference_type,
            user_id,
            quantity,
            unit_cost,
            notes,
            moved_at,
            created_at
        )
        values (
            v_product_id,
            2,
            v_sale_order_id,
            'sale_order',
            v_user_id,
            -abs(v_quantity),
            v_unit_cost,
            'Venda manual presencial - pagamento em Dinheiro',
            v_now,
            v_now
        );
    end loop;

    ---------------------------------------------------------------------------
    -- CRIAR PAGAMENTO
    ---------------------------------------------------------------------------
    insert into orders.abacatepay_payments (
        sale_order_id,
        abacate_payment_id,
        external_id,
        payment_method,
        status,
        subtotal,
        shipping_value,
        fee_value,
        total_amount,
        checkout_url,
        raw_create_response,
        raw_webhook_response,
        paid_at,
        created_at,
        updated_at,
        payment_type,
        payment_status,
        request_payload,
        abacate_items,
        stock_deducted_at,
        processed_at,
        br_code,
        br_code_base64,
        include_insurance,
        insurance_percent,
        insurance_value,
        base_amount
    )
    values (
        v_sale_order_id,
        null,
        v_external_id,
        'Dinheiro',
        'paid',
        v_subtotal,
        0,
        0,
        v_total_amount,
        null,
        null,
        null,
        v_now,
        v_now,
        v_now,
        'cash',
        'paid',

        jsonb_build_object(
            'source',
                'manual_sale',

            'payment_method',
                'Dinheiro',

            'catalog_id',
                v_catalog_id,

            'client_id',
                v_client_id,

            'seller_id',
                v_seller_id,

            'seller_user_id',
                v_user_id,

            'user_phone',
                v_user_phone,

            'include_discount',
                v_include_discount,

            'discount_type',
                case
                    when v_include_discount
                        then v_discount_type
                    else null
                end,

            'discount_value',
                case
                    when v_include_discount
                        then v_discount_input
                    else 0
                end,

            'discount_amount',
                v_discount_amount,

            'idempotency_key',
                v_idempotency_key
        ),

        v_items,
        v_now,
        v_now,
        null,
        null,
        v_include_insurance,
        v_insurance_rate,
        v_insurance_value,
        v_insurance_base_value
    )
    returning id
    into v_payment_id;

    ---------------------------------------------------------------------------
    -- RETORNO
    ---------------------------------------------------------------------------
    return jsonb_build_object(
        'sale_order_id',
            v_sale_order_id,

        'status',
            'paid',

        'payment_id',
            v_payment_id,

        'payment_type',
            'Dinheiro',

        'client_id',
            v_client_id,

        'seller_id',
            v_seller_id,

        'seller_user_id',
            v_user_id,

        'subtotal',
            v_subtotal,

        'discount_value',
            v_discount_amount,

        'shipping_value',
            0,

        'insurance_base_value',
            v_insurance_base_value,

        'insurance_rate',
            v_insurance_rate,

        'insurance_value',
            v_insurance_value,

        'total_amount',
            v_total_amount,

        'items',
            (
                select coalesce(
                    jsonb_agg(
                        jsonb_build_object(
                            'product_id',
                                (response_item->>'product_id')::bigint,

                            'quantity',
                                (response_item->>'quantity')::numeric,

                            'unit_price',
                                round(
                                    (response_item->>'unit_price')::numeric,
                                    2
                                ),

                            'subtotal',
                                round(
                                    (response_item->>'subtotal')::numeric,
                                    2
                                ),

                            'total_price',
                                round(
                                    (
                                        (response_item->>'quantity')::numeric *
                                        (response_item->>'unit_price')::numeric
                                    ),
                                    2
                                )
                        )
                    ),
                    '[]'::jsonb
                )
                from jsonb_array_elements(v_items) as response_item
            ),

        'created_at',
            v_now,

        'idempotent',
            false
    );

exception
    when others then
        v_error_message :=
            regexp_replace(
                sqlerrm,
                '^[A-Z_]+:\s*',
                ''
            );

        v_error_code :=
            case
                when sqlerrm like 'OUT_OF_STOCK:%'
                    then 'OUT_OF_STOCK'

                when sqlerrm like 'INVALID_DISCOUNT:%'
                    then 'INVALID_DISCOUNT'

                when sqlerrm like 'INVALID_INSURANCE:%'
                    then 'INVALID_INSURANCE'

                when sqlerrm like 'UNAUTHORIZED:%'
                    then 'UNAUTHORIZED'

                else 'VALIDATION_ERROR'
            end;

        return jsonb_build_object(
            'message',
                v_error_message,

            'code',
                v_error_code
        );
end;
$_$;


--
-- Name: register_manual_sale1(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.register_manual_sale1(payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'contacts', 'catalog', 'inventory', 'public'
    AS $_$

declare
    v_now timestamptz := clock_timestamp();

    ---------------------------------------------------------------------------
    -- PAYLOAD
    ---------------------------------------------------------------------------
    v_header_client_id bigint;
    v_client_id bigint;
    v_user_id uuid;
    v_user_phone text;
    v_catalog_id text;
    v_products jsonb;

    ---------------------------------------------------------------------------
    -- ENTREGA / FRETE
    ---------------------------------------------------------------------------
    v_include_delivery boolean := false;
    v_delivery_type text;
    v_shipping_value numeric := 0;
    v_has_address boolean := false;
    v_address jsonb := '{}'::jsonb;

    ---------------------------------------------------------------------------
    -- SEGURO MANUAL
    ---------------------------------------------------------------------------
    v_include_insurance boolean;
    v_insurance_base_value numeric;
    v_insurance_value numeric;
    v_insurance_rate numeric;

    ---------------------------------------------------------------------------
    -- DESCONTO
    ---------------------------------------------------------------------------
    v_include_discount boolean;
    v_discount_type text;
    v_discount_input numeric;
    v_discount_amount numeric := 0;

    ---------------------------------------------------------------------------
    -- IDEMPOTÊNCIA
    ---------------------------------------------------------------------------
    v_idempotency_key text;
    v_external_id text;

    ---------------------------------------------------------------------------
    -- VENDA
    ---------------------------------------------------------------------------
    v_seller_id bigint;
    v_sale_order_id bigint;
    v_payment_id bigint;
    v_existing_sale_order_id bigint;

    v_subtotal numeric := 0;
    v_total_cost numeric := 0;
    v_total_amount numeric := 0;
    v_total_profit numeric := 0;
    v_margin_percent numeric := 0;

    ---------------------------------------------------------------------------
    -- PRODUTOS
    ---------------------------------------------------------------------------
    v_product_id bigint;
    v_quantity numeric;
    v_available_stock numeric;

    v_unit_price numeric;
    v_unit_cost numeric;

    v_item_subtotal numeric;
    v_item_total_cost numeric;
    v_item_discount numeric;
    v_item_total_amount numeric;
    v_item_profit numeric;
    v_item_margin numeric;

    v_items jsonb := '[]'::jsonb;
    v_item jsonb;

    v_duplicate_product_id bigint;

    ---------------------------------------------------------------------------
    -- ERROS
    ---------------------------------------------------------------------------
    v_error_message text;
    v_error_code text;

begin

    ---------------------------------------------------------------------------
    -- VALIDAR PAYLOAD
    ---------------------------------------------------------------------------
    if payload is null
       or jsonb_typeof(payload) <> 'object' then

        raise exception
            'VALIDATION_ERROR: Payload JSON inválido.';

    end if;

    ---------------------------------------------------------------------------
    -- LER PAYLOAD
    ---------------------------------------------------------------------------
    begin

        v_header_client_id :=
            nullif(
                payload->>'header_client_id',
                ''
            )::bigint;

        v_client_id :=
            nullif(
                payload->>'client_id',
                ''
            )::bigint;

        v_user_id :=
            nullif(
                payload->>'user_id',
                ''
            )::uuid;

        v_user_phone :=
            nullif(
                trim(
                    payload->>'user_phone'
                ),
                ''
            );

        v_catalog_id :=
            nullif(
                trim(
                    payload->>'catalog_id'
                ),
                ''
            );

        v_products :=
            coalesce(
                payload->'products',
                '[]'::jsonb
            );

        -----------------------------------------------------------------------
        -- ENTREGA / FRETE
        -----------------------------------------------------------------------
        v_include_delivery :=
            coalesce(
                nullif(
                    payload->>'include_delivery',
                    ''
                )::boolean,
                false
            );

        v_delivery_type :=
            nullif(
                lower(
                    trim(
                        coalesce(
                            payload->>'delivery_type',
                            ''
                        )
                    )
                ),
                ''
            );

        v_shipping_value :=
            round(
                coalesce(
                    nullif(
                        payload->>'shipping_value',
                        ''
                    )::numeric,
                    0
                ),
                2
            );

        v_has_address :=
            coalesce(
                nullif(
                    payload->>'has_address',
                    ''
                )::boolean,
                false
            );

        v_address :=
            case
                when jsonb_typeof(
                    payload->'address'
                ) = 'object'
                then payload->'address'

                else '{}'::jsonb
            end;

        -----------------------------------------------------------------------
        -- SEGURO MANUAL
        -----------------------------------------------------------------------
        v_include_insurance :=
            coalesce(
                nullif(
                    payload->>'include_insurance',
                    ''
                )::boolean,
                false
            );

        v_insurance_base_value :=
            round(
                coalesce(
                    nullif(
                        payload->>'insurance_base_value',
                        ''
                    )::numeric,
                    0
                ),
                2
            );

        v_insurance_value :=
            round(
                coalesce(
                    nullif(
                        payload->>'insurance_value',
                        ''
                    )::numeric,
                    0
                ),
                2
            );

        v_insurance_rate :=
            coalesce(
                nullif(
                    payload->>'insurance_rate',
                    ''
                )::numeric,
                0
            );

        -----------------------------------------------------------------------
        -- DESCONTO
        -----------------------------------------------------------------------
        v_include_discount :=
            coalesce(
                nullif(
                    payload->>'include_discount',
                    ''
                )::boolean,
                false
            );

        v_discount_type :=
            lower(
                coalesce(
                    nullif(
                        trim(
                            payload->>'discount_type'
                        ),
                        ''
                    ),
                    'fixed'
                )
            );

        v_discount_input :=
            coalesce(
                nullif(
                    payload->>'discount_value',
                    ''
                )::numeric,
                0
            );

        -----------------------------------------------------------------------
        -- IDEMPOTÊNCIA
        -----------------------------------------------------------------------
        v_idempotency_key :=
            nullif(
                trim(
                    payload->>'idempotency_key'
                ),
                ''
            );

    exception

        when invalid_text_representation then
            raise exception
                'VALIDATION_ERROR: Um ou mais campos possuem formato inválido.';

        when numeric_value_out_of_range then
            raise exception
                'VALIDATION_ERROR: Um ou mais valores numéricos estão fora do limite.';

    end;

    ---------------------------------------------------------------------------
    -- VALIDAR CLIENTE
    ---------------------------------------------------------------------------
    if v_header_client_id is null
       or v_header_client_id <= 0 then

        raise exception
            'VALIDATION_ERROR: header_client_id é obrigatório.';

    end if;

    if v_client_id is null
       or v_client_id <= 0 then

        raise exception
            'VALIDATION_ERROR: client_id é obrigatório.';

    end if;

    if v_header_client_id <> v_client_id then

        raise exception
            'UNAUTHORIZED: header_client_id é diferente de client_id.';

    end if;

    if v_user_id is null then

        raise exception
            'UNAUTHORIZED: user_id do vendedor é obrigatório.';

    end if;

    if not exists (
        select 1
        from contacts.clients c
        where c.id = v_client_id
          and c.is_active = true
    ) then

        raise exception
            'VALIDATION_ERROR: Cliente não encontrado ou inativo.';

    end if;

    ---------------------------------------------------------------------------
    -- LOCALIZAR VENDEDOR
    ---------------------------------------------------------------------------
    select
        s.id
    into
        v_seller_id
    from contacts.sellers s
    where s.user_id = v_user_id
      and s.is_active = true
    limit 1;

    if v_seller_id is null then

        raise exception
            'UNAUTHORIZED: Vendedor não encontrado ou inativo.';

    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR TELEFONE DO VENDEDOR
    ---------------------------------------------------------------------------
    if v_user_phone is not null

       and exists (
            select 1
            from contacts.sellers s
            where s.id = v_seller_id
              and nullif(
                    trim(s.phone),
                    ''
                  ) is not null
       )

       and not exists (
            select 1
            from contacts.sellers s

            where s.id = v_seller_id

              and regexp_replace(
                    coalesce(
                        s.phone,
                        ''
                    ),
                    '[^0-9]',
                    '',
                    'g'
                  )
                  =
                  regexp_replace(
                    v_user_phone,
                    '[^0-9]',
                    '',
                    'g'
                  )
       )
    then

        raise exception
            'UNAUTHORIZED: Telefone não corresponde ao vendedor.';

    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR ENTREGA / FRETE
    ---------------------------------------------------------------------------
    if v_shipping_value < 0 then

        raise exception
            'INVALID_DELIVERY: shipping_value não pode ser negativo.';

    end if;

    if v_include_delivery then

        if v_delivery_type is null then

            raise exception
                'INVALID_DELIVERY: delivery_type é obrigatório quando include_delivery=true.';

        end if;

        if v_shipping_value <= 0 then

            raise exception
                'INVALID_DELIVERY: shipping_value deve ser maior que zero quando include_delivery=true.';

        end if;

    else

        v_delivery_type := null;
        v_shipping_value := 0;
        v_has_address := false;

    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR ARRAY DE PRODUTOS
    ---------------------------------------------------------------------------
    if jsonb_typeof(v_products) <> 'array'
       or jsonb_array_length(v_products) = 0 then

        raise exception
            'VALIDATION_ERROR: Informe ao menos um produto.';

    end if;

    if exists (
        select 1

        from jsonb_array_elements(
            v_products
        ) as product_item

        where jsonb_typeof(
                product_item
              ) <> 'object'

           or not (
                product_item ? 'id'
              )

           or not (
                product_item ? 'quantity'
              )

           or coalesce(
                product_item->>'id',
                ''
              ) !~ '^[0-9]+$'

           or coalesce(
                product_item->>'quantity',
                ''
              ) !~ '^[0-9]+([.][0]+)?$'

           or (
                product_item->>'id'
              )::numeric <= 0

           or (
                product_item->>'quantity'
              )::numeric <= 0

           or trunc(
                (
                    product_item->>'quantity'
                )::numeric
              )
              <>
              (
                    product_item->>'quantity'
              )::numeric
    ) then

        raise exception
            'VALIDATION_ERROR: Cada produto deve possuir id válido e quantidade inteira maior que zero.';

    end if;

    ---------------------------------------------------------------------------
    -- IMPEDIR PRODUTOS REPETIDOS
    ---------------------------------------------------------------------------
    select
        repeated.product_id

    into
        v_duplicate_product_id

    from (
        select
            (
                product_item->>'id'
            )::bigint as product_id

        from jsonb_array_elements(
            v_products
        ) as product_item

        group by
            (
                product_item->>'id'
            )::bigint

        having count(*) > 1

    ) as repeated

    limit 1;

    if v_duplicate_product_id is not null then

        raise exception
            'VALIDATION_ERROR: Produto % informado mais de uma vez.',
            v_duplicate_product_id;

    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR TIPO DE MOVIMENTO DE SAÍDA
    ---------------------------------------------------------------------------
    if not exists (
        select 1
        from inventory.movement_types mt
        where mt.id = 2
          and mt.operation = 'out'
    ) then

        raise exception
            'VALIDATION_ERROR: movement_type_id 2 não existe ou não representa uma saída.';

    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR SEGURO MANUAL
    --
    -- NOVA REGRA:
    -- O USUÁRIO DIGITA DIRETAMENTE O VALOR DO SEGURO.
    --
    -- NÃO EXISTE MAIS:
    -- base obrigatória
    -- taxa obrigatória de 15%
    -- cálculo automático
    ---------------------------------------------------------------------------
    if v_include_insurance then

        if v_insurance_value <= 0 then

            raise exception
                'INVALID_INSURANCE: insurance_value deve ser maior que zero.';

        end if;

        -----------------------------------------------------------------------
        -- BASE E TAXA NÃO SÃO MAIS USADAS
        -----------------------------------------------------------------------
        v_insurance_base_value := 0;
        v_insurance_rate := 0;

    else

        v_insurance_base_value := 0;
        v_insurance_value := 0;
        v_insurance_rate := 0;

    end if;

    ---------------------------------------------------------------------------
    -- IDEMPOTÊNCIA
    ---------------------------------------------------------------------------
    if v_idempotency_key is not null then

        v_external_id :=
            'manual-sale:' ||
            v_client_id::text ||
            ':' ||
            v_idempotency_key;

        perform pg_advisory_xact_lock(
            hashtextextended(
                v_external_id,
                0
            )
        );

        select
            ap.sale_order_id

        into
            v_existing_sale_order_id

        from orders.abacatepay_payments ap

        where ap.external_id =
              v_external_id

        limit 1;

        -----------------------------------------------------------------------
        -- VENDA JÁ EXISTE
        -----------------------------------------------------------------------
        if v_existing_sale_order_id is not null then

            return (
                select
                    jsonb_build_object(

                        'sale_order_id',
                            so.id,

                        'status',
                            so.status,

                        'payment_id',
                            ap.id,

                        'payment_type',
                            ap.payment_method,

                        'client_id',
                            so.client_id,

                        'seller_id',
                            so.seller_id,

                        'seller_user_id',
                            seller.user_id,

                        'subtotal',
                            round(
                                coalesce(
                                    so.subtotal,
                                    0
                                ),
                                2
                            ),

                        'discount_value',
                            round(
                                coalesce(
                                    so.discount,
                                    0
                                ),
                                2
                            ),

                        'include_delivery',
                            coalesce(
                                ap.include_delivery,
                                false
                            ),

                        'delivery_type',
                            ap.request_payload
                              ->>'delivery_type',

                        'shipping_value',
                            round(
                                coalesce(
                                    so.shipping_value,
                                    0
                                ),
                                2
                            ),

                        'insurance_base_value',
                            round(
                                coalesce(
                                    ap.base_amount,
                                    0
                                ),
                                2
                            ),

                        'insurance_rate',
                            round(
                                coalesce(
                                    ap.insurance_percent,
                                    0
                                ),
                                2
                            ),

                        'insurance_value',
                            round(
                                coalesce(
                                    ap.insurance_value,
                                    0
                                ),
                                2
                            ),

                        'total_amount',
                            round(
                                coalesce(
                                    so.total_amount,
                                    0
                                ),
                                2
                            ),

                        'items',
                            coalesce(
                                (
                                    select
                                        jsonb_agg(
                                            jsonb_build_object(

                                                'product_id',
                                                    soi.product_id,

                                                'quantity',
                                                    soi.quantity,

                                                'unit_price',
                                                    round(
                                                        soi.unit_price,
                                                        2
                                                    ),

                                                'subtotal',
                                                    round(
                                                        soi.subtotal,
                                                        2
                                                    ),

                                                'total_price',
                                                    round(
                                                        soi.total_price,
                                                        2
                                                    )
                                            )
                                            order by soi.id
                                        )

                                    from orders.sale_order_items soi

                                    where soi.sale_order_id =
                                          so.id
                                ),
                                '[]'::jsonb
                            ),

                        'created_at',
                            so.created_at,

                        'idempotent',
                            true
                    )

                from orders.sale_orders so

                join contacts.sellers seller
                  on seller.id =
                     so.seller_id

                join orders.abacatepay_payments ap
                  on ap.sale_order_id =
                     so.id

                where so.id =
                      v_existing_sale_order_id

                  and ap.external_id =
                      v_external_id

                limit 1
            );

        end if;

    else

        v_external_id :=
            'manual-sale:auto:' ||
            v_client_id::text ||
            ':' ||
            md5(
                v_user_id::text ||
                v_now::text ||
                txid_current()::text ||
                random()::text
            );

    end if;

    ---------------------------------------------------------------------------
    -- VALIDAR / BLOQUEAR / SOMAR PRODUTOS
    ---------------------------------------------------------------------------
    for v_product_id, v_quantity in

        select
            (
                product_item->>'id'
            )::bigint,

            (
                product_item->>'quantity'
            )::numeric

        from jsonb_array_elements(
            v_products
        ) as product_item

        order by
            (
                product_item->>'id'
            )::bigint

    loop

        select
            sb.quantity,
            round(
                p.sale_price,
                2
            ),
            round(
                p.cost_price,
                2
            )

        into
            v_available_stock,
            v_unit_price,
            v_unit_cost

        from catalog.products p

        join inventory.stock_balances sb
          on sb.product_id =
             p.id

        where p.id =
              v_product_id

          and p.is_active =
              true

          and p.is_deleted =
              false

          and p.is_service =
              false

        for update of sb;

        if not found then

            if exists (
                select 1
                from catalog.products p
                where p.id =
                      v_product_id
            ) then

                raise exception
                    'VALIDATION_ERROR: Produto % está inativo, excluído, é serviço ou não possui saldo.',
                    v_product_id;

            end if;

            raise exception
                'VALIDATION_ERROR: Produto % não encontrado.',
                v_product_id;

        end if;

        if v_unit_price is null
           or v_unit_price <= 0 then

            raise exception
                'VALIDATION_ERROR: Produto % possui preço de venda inválido.',
                v_product_id;

        end if;

        v_unit_cost :=
            coalesce(
                v_unit_cost,
                0
            );

        if v_available_stock <
           v_quantity then

            raise exception
                'OUT_OF_STOCK: Estoque insuficiente para o produto %. Disponível: %. Solicitado: %.',
                v_product_id,
                v_available_stock,
                v_quantity;

        end if;

        -----------------------------------------------------------------------
        -- SUBTOTAL ITEM
        -----------------------------------------------------------------------
        v_item_subtotal :=
            round(
                v_unit_price *
                v_quantity,
                2
            );

        -----------------------------------------------------------------------
        -- CUSTO ITEM
        -----------------------------------------------------------------------
        v_item_total_cost :=
            round(
                v_unit_cost *
                v_quantity,
                2
            );

        -----------------------------------------------------------------------
        -- SUBTOTAL GERAL
        -----------------------------------------------------------------------
        v_subtotal :=
            round(
                v_subtotal +
                v_item_subtotal,
                2
            );

        -----------------------------------------------------------------------
        -- CUSTO TOTAL
        -----------------------------------------------------------------------
        v_total_cost :=
            round(
                v_total_cost +
                v_item_total_cost,
                2
            );

        -----------------------------------------------------------------------
        -- GUARDA ITEM
        -----------------------------------------------------------------------
        v_items :=
            v_items ||
            jsonb_build_array(
                jsonb_build_object(

                    'product_id',
                        v_product_id,

                    'quantity',
                        v_quantity,

                    'unit_price',
                        v_unit_price,

                    'unit_cost',
                        v_unit_cost,

                    'subtotal',
                        v_item_subtotal,

                    'total_cost',
                        v_item_total_cost
                )
            );

    end loop;

    if v_subtotal <= 0 then

        raise exception
            'VALIDATION_ERROR: Subtotal deve ser maior que zero.';

    end if;

    ---------------------------------------------------------------------------
    -- CALCULAR DESCONTO
    ---------------------------------------------------------------------------
    if v_include_discount then

        if v_discount_input < 0 then

            raise exception
                'INVALID_DISCOUNT: Desconto não pode ser negativo.';

        end if;

        case v_discount_type

            -------------------------------------------------------------------
            -- FIXO
            -------------------------------------------------------------------
            when 'fixed' then

                v_discount_amount :=
                    round(
                        v_discount_input,
                        2
                    );

            -------------------------------------------------------------------
            -- PERCENTAGE
            -------------------------------------------------------------------
            when 'percentage' then

                if v_discount_input >= 100 then

                    raise exception
                        'INVALID_DISCOUNT: Percentual deve ser menor que 100.';

                end if;

                v_discount_amount :=
                    round(
                        v_subtotal *
                        v_discount_input /
                        100,
                        2
                    );

            -------------------------------------------------------------------
            -- PERCENTUAL
            -------------------------------------------------------------------
            when 'percentual' then

                if v_discount_input >= 100 then

                    raise exception
                        'INVALID_DISCOUNT: Percentual deve ser menor que 100.';

                end if;

                v_discount_amount :=
                    round(
                        v_subtotal *
                        v_discount_input /
                        100,
                        2
                    );

            else

                raise exception
                    'INVALID_DISCOUNT: discount_type deve ser fixed ou percentage.';

        end case;

        if v_discount_amount >=
           v_subtotal then

            raise exception
                'INVALID_DISCOUNT: Desconto deve ser menor que o subtotal.';

        end if;

    else

        v_discount_amount := 0;

    end if;

    ---------------------------------------------------------------------------
    -- TOTAL DA VENDA
    --
    -- subtotal
    -- - desconto
    -- + frete escolhido no front
    -- + seguro manual
    ---------------------------------------------------------------------------
    v_total_amount :=
        round(
            v_subtotal
            - v_discount_amount
            + v_shipping_value
            + v_insurance_value,
            2
        );

    if v_total_amount <= 0 then

        raise exception
            'VALIDATION_ERROR: Total da venda deve ser maior que zero.';

    end if;

    ---------------------------------------------------------------------------
    -- LUCRO
    ---------------------------------------------------------------------------
    v_total_profit :=
        round(
            v_total_amount -
            v_total_cost,
            2
        );

    ---------------------------------------------------------------------------
    -- MARGEM
    ---------------------------------------------------------------------------
    v_margin_percent :=
        case

            when v_total_amount > 0 then

                round(
                    v_total_profit /
                    v_total_amount *
                    100,
                    4
                )

            else
                0

        end;

    ---------------------------------------------------------------------------
    -- CRIAR PEDIDO
    ---------------------------------------------------------------------------
    insert into orders.sale_orders (
        client_id,
        seller_id,
        order_date,
        status,
        notes,

        total_cost,
        subtotal,
        discount,
        total_amount,
        total_profit,
        margin_percent,

        shipping_value,
        payment_fee_value,

        coupon_code,
        coupon_discount_kind,
        coupon_discount_value,
        coupon_discount_amount,

        created_at,
        updated_at
    )
    values (
        v_client_id,
        v_seller_id,
        current_date,
        'paid',

        concat_ws(
            ' | ',

            'Venda manual presencial',

            case
                when v_catalog_id is not null
                    then
                        'Catálogo: ' ||
                        v_catalog_id
            end,

            'Pagamento: Dinheiro'
        ),

        v_total_cost,
        v_subtotal,
        v_discount_amount,
        v_total_amount,
        v_total_profit,
        v_margin_percent,

        -----------------------------------------------------------------------
        -- FRETE DIGITADO NO FRONT
        -----------------------------------------------------------------------
        v_shipping_value,

        0,

        null,

        case

            when v_include_discount
             and v_discount_type =
                 'fixed'
                then 'FIXED'

            when v_include_discount
                then 'PERCENTAGE'

            else
                null

        end,

        case

            when v_include_discount
                then round(
                    v_discount_input,
                    2
                )

            else
                0

        end,

        v_discount_amount,

        v_now,
        v_now
    )
    returning id
    into v_sale_order_id;

    ---------------------------------------------------------------------------
    -- CRIAR ITENS / ESTOQUE / MOVIMENTO
    ---------------------------------------------------------------------------
    for v_item in

        select value
        from jsonb_array_elements(
            v_items
        )

    loop

        v_product_id :=
            (
                v_item->>'product_id'
            )::bigint;

        v_quantity :=
            (
                v_item->>'quantity'
            )::numeric;

        v_unit_price :=
            (
                v_item->>'unit_price'
            )::numeric;

        v_unit_cost :=
            (
                v_item->>'unit_cost'
            )::numeric;

        v_item_subtotal :=
            (
                v_item->>'subtotal'
            )::numeric;

        v_item_total_cost :=
            (
                v_item->>'total_cost'
            )::numeric;

        -----------------------------------------------------------------------
        -- DESCONTO PROPORCIONAL
        -----------------------------------------------------------------------
        v_item_discount :=
            case

                when v_subtotal > 0 then

                    round(
                        v_discount_amount *
                        v_item_subtotal /
                        v_subtotal,
                        2
                    )

                else
                    0

            end;

        -----------------------------------------------------------------------
        -- TOTAL DO ITEM
        --
        -- FRETE E SEGURO NÃO SÃO DISTRIBUÍDOS NOS ITENS.
        -----------------------------------------------------------------------
        v_item_total_amount :=
            round(
                v_item_subtotal -
                v_item_discount,
                2
            );

        -----------------------------------------------------------------------
        -- LUCRO ITEM
        -----------------------------------------------------------------------
        v_item_profit :=
            round(
                v_item_total_amount -
                v_item_total_cost,
                2
            );

        -----------------------------------------------------------------------
        -- MARGEM ITEM
        -----------------------------------------------------------------------
        v_item_margin :=
            case

                when v_item_total_amount > 0 then

                    round(
                        v_item_profit /
                        v_item_total_amount *
                        100,
                        4
                    )

                else
                    0

            end;

        -----------------------------------------------------------------------
        -- INSERT ITEM
        -----------------------------------------------------------------------
        insert into orders.sale_order_items (
            sale_order_id,
            product_id,
            quantity,
            unit_price,
            created_at,

            unit_cost,
            seller_id,

            margin_value,
            total_cost,
            subtotal,
            discount,
            total_amount,
            total_profit,
            margin_percent
        )
        values (
            v_sale_order_id,
            v_product_id,
            v_quantity,
            v_unit_price,
            v_now,

            v_unit_cost,
            v_seller_id,

            v_item_profit,
            v_item_total_cost,
            v_item_subtotal,
            v_item_discount,
            v_item_total_amount,
            v_item_profit,
            v_item_margin
        );

        -----------------------------------------------------------------------
        -- BAIXAR ESTOQUE
        -----------------------------------------------------------------------
        update inventory.stock_balances

        set
            quantity =
                quantity -
                v_quantity,

            updated_at =
                v_now

        where product_id =
              v_product_id

          and quantity >=
              v_quantity;

        if not found then

            raise exception
                'OUT_OF_STOCK: Falha ao baixar estoque do produto %.',
                v_product_id;

        end if;

        -----------------------------------------------------------------------
        -- MOVIMENTAÇÃO
        -----------------------------------------------------------------------
        insert into inventory.stock_movements (
            product_id,
            movement_type_id,
            reference_id,
            reference_type,
            user_id,

            quantity,
            unit_cost,
            notes,

            moved_at,
            created_at
        )
        values (
            v_product_id,
            2,
            v_sale_order_id,
            'sale_order',
            v_user_id,

            -abs(
                v_quantity
            ),

            v_unit_cost,

            'Venda manual presencial - pagamento em Dinheiro',

            v_now,
            v_now
        );

    end loop;

    ---------------------------------------------------------------------------
    -- CRIAR PAGAMENTO
    ---------------------------------------------------------------------------
    insert into orders.abacatepay_payments (
        sale_order_id,
        abacate_payment_id,
        external_id,

        payment_method,
        status,

        subtotal,

        -----------------------------------------------------------------------
        -- FRETE
        -----------------------------------------------------------------------
        shipping_value,

        fee_value,
        total_amount,

        checkout_url,
        raw_create_response,
        raw_webhook_response,

        paid_at,
        created_at,
        updated_at,

        payment_type,
        payment_status,

        request_payload,
        abacate_items,

        stock_deducted_at,
        processed_at,

        br_code,
        br_code_base64,

        -----------------------------------------------------------------------
        -- ENTREGA
        -----------------------------------------------------------------------
        include_delivery,

        -----------------------------------------------------------------------
        -- SEGURO
        -----------------------------------------------------------------------
        include_insurance,
        insurance_percent,
        insurance_value,
        base_amount
    )
    values (
        v_sale_order_id,
        null,
        v_external_id,

        'Dinheiro',
        'paid',

        v_subtotal,

        -----------------------------------------------------------------------
        -- FRETE DIGITADO NO FRONT
        -----------------------------------------------------------------------
        v_shipping_value,

        0,

        -----------------------------------------------------------------------
        -- TOTAL COM FRETE + SEGURO MANUAL
        -----------------------------------------------------------------------
        v_total_amount,

        null,
        null,
        null,

        v_now,
        v_now,
        v_now,

        'cash',
        'paid',

        -----------------------------------------------------------------------
        -- REQUEST PAYLOAD
        -----------------------------------------------------------------------
        jsonb_build_object(

            'source',
                'manual_sale',

            'payment_method',
                'Dinheiro',

            'catalog_id',
                v_catalog_id,

            'client_id',
                v_client_id,

            'seller_id',
                v_seller_id,

            'seller_user_id',
                v_user_id,

            'user_phone',
                v_user_phone,

            -------------------------------------------------------------------
            -- ENTREGA
            -------------------------------------------------------------------
            'include_delivery',
                v_include_delivery,

            'delivery_type',
                v_delivery_type,

            'shipping_value',
                v_shipping_value,

            'has_address',
                v_has_address,

            'address',
                v_address,

            -------------------------------------------------------------------
            -- SEGURO MANUAL
            -------------------------------------------------------------------
            'include_insurance',
                v_include_insurance,

            'insurance_base_value',
                v_insurance_base_value,

            'insurance_rate',
                v_insurance_rate,

            'insurance_value',
                v_insurance_value,

            -------------------------------------------------------------------
            -- DESCONTO
            -------------------------------------------------------------------
            'include_discount',
                v_include_discount,

            'discount_type',
                case

                    when v_include_discount
                        then v_discount_type

                    else
                        null

                end,

            'discount_value',
                case

                    when v_include_discount
                        then v_discount_input

                    else
                        0

                end,

            'discount_amount',
                v_discount_amount,

            -------------------------------------------------------------------
            -- VALORES
            -------------------------------------------------------------------
            'subtotal',
                v_subtotal,

            'total_amount',
                v_total_amount,

            -------------------------------------------------------------------
            -- IDEMPOTÊNCIA
            -------------------------------------------------------------------
            'idempotency_key',
                v_idempotency_key
        ),

        -----------------------------------------------------------------------
        -- ITENS
        -----------------------------------------------------------------------
        v_items,

        v_now,
        v_now,

        null,
        null,

        -----------------------------------------------------------------------
        -- INCLUDE DELIVERY
        -----------------------------------------------------------------------
        v_include_delivery,

        -----------------------------------------------------------------------
        -- SEGURO MANUAL
        -----------------------------------------------------------------------
        v_include_insurance,
        v_insurance_rate,
        v_insurance_value,
        v_insurance_base_value
    )
    returning id
    into v_payment_id;

    ---------------------------------------------------------------------------
    -- RETORNO
    ---------------------------------------------------------------------------
    return jsonb_build_object(

        'sale_order_id',
            v_sale_order_id,

        'status',
            'paid',

        'payment_id',
            v_payment_id,

        'payment_type',
            'Dinheiro',

        'client_id',
            v_client_id,

        'seller_id',
            v_seller_id,

        'seller_user_id',
            v_user_id,

        -----------------------------------------------------------------------
        -- VALORES
        -----------------------------------------------------------------------
        'subtotal',
            v_subtotal,

        'discount_value',
            v_discount_amount,

        -----------------------------------------------------------------------
        -- ENTREGA
        -----------------------------------------------------------------------
        'include_delivery',
            v_include_delivery,

        'delivery_type',
            v_delivery_type,

        'shipping_value',
            v_shipping_value,

        -----------------------------------------------------------------------
        -- SEGURO MANUAL
        -----------------------------------------------------------------------
        'insurance_base_value',
            v_insurance_base_value,

        'insurance_rate',
            v_insurance_rate,

        'insurance_value',
            v_insurance_value,

        -----------------------------------------------------------------------
        -- TOTAL
        -----------------------------------------------------------------------
        'total_amount',
            v_total_amount,

        -----------------------------------------------------------------------
        -- ITENS
        -----------------------------------------------------------------------
        'items',
            (
                select
                    coalesce(
                        jsonb_agg(
                            jsonb_build_object(

                                'product_id',
                                    (
                                        response_item->>'product_id'
                                    )::bigint,

                                'quantity',
                                    (
                                        response_item->>'quantity'
                                    )::numeric,

                                'unit_price',
                                    round(
                                        (
                                            response_item->>'unit_price'
                                        )::numeric,
                                        2
                                    ),

                                'subtotal',
                                    round(
                                        (
                                            response_item->>'subtotal'
                                        )::numeric,
                                        2
                                    ),

                                'total_price',
                                    round(
                                        (
                                            (
                                                response_item->>'quantity'
                                            )::numeric
                                            *
                                            (
                                                response_item->>'unit_price'
                                            )::numeric
                                        ),
                                        2
                                    )
                            )
                        ),
                        '[]'::jsonb
                    )

                from jsonb_array_elements(
                    v_items
                ) as response_item
            ),

        'created_at',
            v_now,

        'idempotent',
            false
    );

exception

    when others then

        v_error_message :=
            regexp_replace(
                sqlerrm,
                '^[A-Z_]+:\s*',
                ''
            );

        v_error_code :=
            case

                when sqlerrm like
                     'OUT_OF_STOCK:%'
                    then
                        'OUT_OF_STOCK'

                when sqlerrm like
                     'INVALID_DISCOUNT:%'
                    then
                        'INVALID_DISCOUNT'

                when sqlerrm like
                     'INVALID_INSURANCE:%'
                    then
                        'INVALID_INSURANCE'

                when sqlerrm like
                     'INVALID_DELIVERY:%'
                    then
                        'INVALID_DELIVERY'

                when sqlerrm like
                     'UNAUTHORIZED:%'
                    then
                        'UNAUTHORIZED'

                else
                    'VALIDATION_ERROR'

            end;

        return jsonb_build_object(

            'message',
                v_error_message,

            'code',
                v_error_code
        );

end;

$_$;


--
-- Name: register_manual_sale_registered_client(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.register_manual_sale_registered_client(payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'orders', 'contacts', 'catalog', 'inventory'
    AS $_$
declare
    v_now timestamptz := clock_timestamp();

    ---------------------------------------------------------------------------
    -- PAYLOAD
    ---------------------------------------------------------------------------
    v_client_id bigint;
    v_seller_id bigint;
    v_user_id uuid;
    v_user_phone text;
    v_catalog_id text;
    v_products jsonb;

    v_include_insurance boolean;
    v_insurance_base_value numeric;
    v_insurance_value numeric;
    v_insurance_rate numeric;
    v_expected_insurance numeric;

    v_include_discount boolean;
    v_discount_type text;
    v_discount_input numeric;
    v_discount_amount numeric := 0;

    v_idempotency_key text;
    v_external_id text;

    ---------------------------------------------------------------------------
    -- VENDA
    ---------------------------------------------------------------------------
    v_sale_order_id bigint;
    v_payment_id bigint;
    v_existing_sale_order_id bigint;

    v_subtotal numeric := 0;
    v_total_cost numeric := 0;
    v_total_amount numeric := 0;
    v_total_profit numeric := 0;
    v_margin_percent numeric := 0;

    ---------------------------------------------------------------------------
    -- PRODUTOS
    ---------------------------------------------------------------------------
    v_product_id bigint;
    v_quantity numeric;
    v_available_stock numeric;

    v_unit_price numeric;
    v_unit_cost numeric;

    v_item_subtotal numeric;
    v_item_total_cost numeric;
    v_item_discount numeric;
    v_item_total_amount numeric;
    v_item_profit numeric;
    v_item_margin numeric;

    v_items jsonb := '[]'::jsonb;
    v_item jsonb;

    v_duplicate_product_id bigint;

    ---------------------------------------------------------------------------
    -- ERROS
    ---------------------------------------------------------------------------
    v_error_message text;
    v_error_code text;

begin

    ---------------------------------------------------------------------------
    -- VALIDAR PAYLOAD
    ---------------------------------------------------------------------------
    if payload is null
       or jsonb_typeof(payload) <> 'object' then

        raise exception
            'VALIDATION_ERROR: Payload JSON inválido.';

    end if;


    ---------------------------------------------------------------------------
    -- LER PAYLOAD
    ---------------------------------------------------------------------------
    begin

        v_client_id :=
            nullif(payload->>'client_id', '')::bigint;

        v_seller_id :=
            nullif(payload->>'seller_id', '')::bigint;

        v_user_id :=
            nullif(payload->>'user_id', '')::uuid;

        v_user_phone :=
            nullif(trim(payload->>'user_phone'), '');

        v_catalog_id :=
            nullif(trim(payload->>'catalog_id'), '');

        v_products :=
            coalesce(
                payload->'products',
                '[]'::jsonb
            );

        v_include_insurance :=
            coalesce(
                nullif(payload->>'include_insurance', '')::boolean,
                false
            );

        v_insurance_base_value :=
            round(
                coalesce(
                    nullif(payload->>'insurance_base_value', '')::numeric,
                    0
                ),
                2
            );

        v_insurance_value :=
            round(
                coalesce(
                    nullif(payload->>'insurance_value', '')::numeric,
                    0
                ),
                2
            );

        v_insurance_rate :=
            coalesce(
                nullif(payload->>'insurance_rate', '')::numeric,
                15
            );

        v_include_discount :=
            coalesce(
                nullif(payload->>'include_discount', '')::boolean,
                false
            );

        v_discount_type :=
            lower(
                coalesce(
                    nullif(trim(payload->>'discount_type'), ''),
                    'fixed'
                )
            );

        v_discount_input :=
            coalesce(
                nullif(payload->>'discount_value', '')::numeric,
                0
            );

        v_idempotency_key :=
            nullif(
                trim(payload->>'idempotency_key'),
                ''
            );

    exception
        when invalid_text_representation then

            raise exception
                'VALIDATION_ERROR: Um ou mais campos possuem formato inválido.';

        when numeric_value_out_of_range then

            raise exception
                'VALIDATION_ERROR: Um ou mais valores numéricos estão fora do limite.';

    end;


    ---------------------------------------------------------------------------
    -- VALIDAR CLIENTE
    --
    -- DIFERENÇA DA FUNCTION ANTIGA:
    -- NÃO EXISTE header_client_id.
    --
    -- Aqui recebemos diretamente o ID do cliente que acabou de ser
    -- cadastrado pelo fluxo.
    ---------------------------------------------------------------------------
    if v_client_id is null
       or v_client_id <= 0 then

        raise exception
            'VALIDATION_ERROR: client_id do cliente cadastrado é obrigatório.';

    end if;


    /*
     * Não exigimos is_active = true aqui.
     *
     * Esse fluxo ocorre imediatamente após o cadastro do cliente e,
     * dependendo do processo de cadastro, o registro pode ainda não ter
     * passado pela mesma condição de ativação utilizada pela function antiga.
     *
     * Porém o cliente PRECISA existir em contacts.clients.
     */
    if not exists (
        select 1
          from contacts.clients c
         where c.id = v_client_id
    ) then

        raise exception
            'VALIDATION_ERROR: Cliente cadastrado não encontrado.';

    end if;


    ---------------------------------------------------------------------------
    -- VALIDAR VENDEDOR
    ---------------------------------------------------------------------------
    if v_seller_id is null
       or v_seller_id <= 0 then

        raise exception
            'UNAUTHORIZED: seller_id é obrigatório.';

    end if;


    if v_user_id is null then

        raise exception
            'UNAUTHORIZED: user_id do vendedor é obrigatório.';

    end if;


    /*
     * Garante que seller_id e user_id pertencem ao MESMO vendedor.
     */
    if not exists (
        select 1
          from contacts.sellers s
         where s.id = v_seller_id
           and s.user_id = v_user_id
           and s.is_active = true
    ) then

        raise exception
            'UNAUTHORIZED: Vendedor não encontrado, inativo ou seller_id não corresponde ao user_id.';

    end if;


    ---------------------------------------------------------------------------
    -- VALIDAR TELEFONE DO VENDEDOR
    ---------------------------------------------------------------------------
    if v_user_phone is not null
       and exists (
            select 1
              from contacts.sellers s
             where s.id = v_seller_id
               and nullif(trim(s.phone), '') is not null
       )
       and not exists (
            select 1
              from contacts.sellers s
             where s.id = v_seller_id
               and regexp_replace(
                    coalesce(s.phone, ''),
                    '[^0-9]',
                    '',
                    'g'
               ) = regexp_replace(
                    v_user_phone,
                    '[^0-9]',
                    '',
                    'g'
               )
       ) then

        raise exception
            'UNAUTHORIZED: Telefone não corresponde ao vendedor.';

    end if;


    ---------------------------------------------------------------------------
    -- VALIDAR PRODUTOS
    ---------------------------------------------------------------------------
    if jsonb_typeof(v_products) <> 'array'
       or jsonb_array_length(v_products) = 0 then

        raise exception
            'VALIDATION_ERROR: Informe ao menos um produto.';

    end if;


    if exists (
        select 1
          from jsonb_array_elements(v_products) as product_item
         where jsonb_typeof(product_item) <> 'object'
            or not (product_item ? 'id')
            or not (product_item ? 'quantity')
            or coalesce(product_item->>'id', '') !~ '^[0-9]+$'
            or coalesce(product_item->>'quantity', '')
                !~ '^[0-9]+([.][0]+)?$'
            or (product_item->>'id')::numeric <= 0
            or (product_item->>'quantity')::numeric <= 0
            or trunc(
                (product_item->>'quantity')::numeric
            ) <> (product_item->>'quantity')::numeric
    ) then

        raise exception
            'VALIDATION_ERROR: Cada produto deve possuir id válido e quantidade inteira maior que zero.';

    end if;


    ---------------------------------------------------------------------------
    -- IMPEDIR PRODUTOS REPETIDOS
    ---------------------------------------------------------------------------
    select repeated.product_id
      into v_duplicate_product_id
      from (
            select
                (product_item->>'id')::bigint as product_id
              from jsonb_array_elements(v_products) as product_item
             group by (product_item->>'id')::bigint
            having count(*) > 1
      ) repeated
     limit 1;


    if v_duplicate_product_id is not null then

        raise exception
            'VALIDATION_ERROR: Produto % informado mais de uma vez.',
            v_duplicate_product_id;

    end if;


    ---------------------------------------------------------------------------
    -- VALIDAR MOVIMENTO DE ESTOQUE
    ---------------------------------------------------------------------------
    if not exists (
        select 1
          from inventory.movement_types mt
         where mt.id = 2
           and mt.operation = 'out'
    ) then

        raise exception
            'VALIDATION_ERROR: movement_type_id 2 não existe ou não representa uma saída.';

    end if;


    ---------------------------------------------------------------------------
    -- VALIDAR SEGURO
    ---------------------------------------------------------------------------
    if v_include_insurance then

        if v_insurance_base_value <= 0 then

            raise exception
                'INVALID_INSURANCE: insurance_base_value deve ser maior que zero.';

        end if;


        if v_insurance_rate <> 15 then

            raise exception
                'INVALID_INSURANCE: insurance_rate deve ser exatamente 15.';

        end if;


        v_expected_insurance :=
            round(
                v_insurance_base_value * 0.15,
                2
            );


        if v_insurance_value <> v_expected_insurance then

            raise exception
                'INVALID_INSURANCE: insurance_value deve ser exatamente %.',
                v_expected_insurance;

        end if;

    else

        v_insurance_base_value := 0;
        v_insurance_value := 0;
        v_insurance_rate := 0;

    end if;


    ---------------------------------------------------------------------------
    -- IDEMPOTÊNCIA
    ---------------------------------------------------------------------------
    if v_idempotency_key is not null then

        v_external_id :=
            'manual-sale-registered:' ||
            v_client_id::text ||
            ':' ||
            v_idempotency_key;


        perform pg_advisory_xact_lock(
            hashtextextended(
                v_external_id,
                0
            )
        );


        select ap.sale_order_id
          into v_existing_sale_order_id
          from orders.abacatepay_payments ap
         where ap.external_id = v_external_id
         limit 1;


        if v_existing_sale_order_id is not null then

            return (
                select jsonb_build_object(
                    'sale_order_id',
                        so.id,

                    'status',
                        so.status,

                    'payment_id',
                        ap.id,

                    'payment_type',
                        ap.payment_method,

                    'client_id',
                        so.client_id,

                    'seller_id',
                        so.seller_id,

                    'seller_user_id',
                        seller.user_id,

                    'subtotal',
                        round(coalesce(so.subtotal, 0), 2),

                    'discount_value',
                        round(coalesce(so.discount, 0), 2),

                    'shipping_value',
                        round(coalesce(so.shipping_value, 0), 2),

                    'insurance_base_value',
                        round(coalesce(ap.base_amount, 0), 2),

                    'insurance_rate',
                        round(coalesce(ap.insurance_percent, 0), 2),

                    'insurance_value',
                        round(coalesce(ap.insurance_value, 0), 2),

                    'total_amount',
                        round(coalesce(so.total_amount, 0), 2),

                    'items',
                        coalesce(
                            (
                                select jsonb_agg(
                                    jsonb_build_object(
                                        'product_id',
                                            soi.product_id,

                                        'quantity',
                                            soi.quantity,

                                        'unit_price',
                                            round(soi.unit_price, 2),

                                        'subtotal',
                                            round(soi.subtotal, 2),

                                        'total_price',
                                            round(soi.total_price, 2)
                                    )
                                    order by soi.id
                                )
                                  from orders.sale_order_items soi
                                 where soi.sale_order_id = so.id
                            ),
                            '[]'::jsonb
                        ),

                    'created_at',
                        so.created_at,

                    'idempotent',
                        true
                )
                  from orders.sale_orders so
                  join contacts.sellers seller
                    on seller.id = so.seller_id
                  join orders.abacatepay_payments ap
                    on ap.sale_order_id = so.id
                 where so.id = v_existing_sale_order_id
                   and ap.external_id = v_external_id
                 limit 1
            );

        end if;

    else

        v_external_id :=
            'manual-sale-registered:auto:' ||
            v_client_id::text ||
            ':' ||
            md5(
                v_user_id::text ||
                v_now::text ||
                txid_current()::text ||
                random()::text
            );

    end if;


    ---------------------------------------------------------------------------
    -- VALIDAR, BLOQUEAR E SOMAR PRODUTOS
    ---------------------------------------------------------------------------
    for v_product_id, v_quantity in

        select
            (product_item->>'id')::bigint,
            (product_item->>'quantity')::numeric
          from jsonb_array_elements(v_products) as product_item
         order by (product_item->>'id')::bigint

    loop

        select
            sb.quantity,
            round(p.sale_price, 2),
            round(p.cost_price, 2)
          into
            v_available_stock,
            v_unit_price,
            v_unit_cost
          from catalog.products p
          join inventory.stock_balances sb
            on sb.product_id = p.id
         where p.id = v_product_id
           and p.is_active = true
           and p.is_deleted = false
           and p.is_service = false
         for update of sb;


        if not found then

            if exists (
                select 1
                  from catalog.products p
                 where p.id = v_product_id
            ) then

                raise exception
                    'VALIDATION_ERROR: Produto % está inativo, excluído, é serviço ou não possui saldo.',
                    v_product_id;

            end if;


            raise exception
                'VALIDATION_ERROR: Produto % não encontrado.',
                v_product_id;

        end if;


        if v_unit_price is null
           or v_unit_price <= 0 then

            raise exception
                'VALIDATION_ERROR: Produto % possui preço de venda inválido.',
                v_product_id;

        end if;


        v_unit_cost :=
            coalesce(
                v_unit_cost,
                0
            );


        if v_available_stock < v_quantity then

            raise exception
                'OUT_OF_STOCK: Estoque insuficiente para o produto %. Disponível: %. Solicitado: %.',
                v_product_id,
                v_available_stock,
                v_quantity;

        end if;


        v_item_subtotal :=
            round(
                v_unit_price * v_quantity,
                2
            );

        v_item_total_cost :=
            round(
                v_unit_cost * v_quantity,
                2
            );

        v_subtotal :=
            round(
                v_subtotal + v_item_subtotal,
                2
            );

        v_total_cost :=
            round(
                v_total_cost + v_item_total_cost,
                2
            );


        v_items :=
            v_items ||
            jsonb_build_array(
                jsonb_build_object(
                    'product_id',
                        v_product_id,

                    'quantity',
                        v_quantity,

                    'unit_price',
                        v_unit_price,

                    'unit_cost',
                        v_unit_cost,

                    'subtotal',
                        v_item_subtotal,

                    'total_cost',
                        v_item_total_cost
                )
            );

    end loop;


    if v_subtotal <= 0 then

        raise exception
            'VALIDATION_ERROR: Subtotal deve ser maior que zero.';

    end if;


    ---------------------------------------------------------------------------
    -- DESCONTO
    ---------------------------------------------------------------------------
    if v_include_discount then

        if v_discount_input < 0 then

            raise exception
                'INVALID_DISCOUNT: Desconto não pode ser negativo.';

        end if;


        case v_discount_type

            when 'fixed' then

                v_discount_amount :=
                    round(
                        v_discount_input,
                        2
                    );


            when 'percentage' then

                if v_discount_input >= 100 then

                    raise exception
                        'INVALID_DISCOUNT: Percentual deve ser menor que 100.';

                end if;


                v_discount_amount :=
                    round(
                        v_subtotal *
                        v_discount_input /
                        100,
                        2
                    );


            when 'percentual' then

                if v_discount_input >= 100 then

                    raise exception
                        'INVALID_DISCOUNT: Percentual deve ser menor que 100.';

                end if;


                v_discount_amount :=
                    round(
                        v_subtotal *
                        v_discount_input /
                        100,
                        2
                    );


            else

                raise exception
                    'INVALID_DISCOUNT: discount_type deve ser fixed ou percentage.';

        end case;


        if v_discount_amount >= v_subtotal then

            raise exception
                'INVALID_DISCOUNT: Desconto deve ser menor que o subtotal.';

        end if;

    else

        v_discount_amount := 0;

    end if;


    ---------------------------------------------------------------------------
    -- TOTAIS
    ---------------------------------------------------------------------------
    v_total_amount :=
        round(
            v_subtotal - v_discount_amount,
            2
        );


    v_total_profit :=
        round(
            v_total_amount - v_total_cost,
            2
        );


    v_margin_percent :=
        case
            when v_total_amount > 0 then

                round(
                    v_total_profit /
                    v_total_amount *
                    100,
                    4
                )

            else 0
        end;


    ---------------------------------------------------------------------------
    -- CRIAR PEDIDO
    ---------------------------------------------------------------------------
    insert into orders.sale_orders (
        client_id,
        seller_id,
        order_date,
        status,
        notes,
        total_cost,
        subtotal,
        discount,
        total_amount,
        total_profit,
        margin_percent,
        shipping_value,
        payment_fee_value,
        coupon_code,
        coupon_discount_kind,
        coupon_discount_value,
        coupon_discount_amount,
        created_at,
        updated_at
    )
    values (
        v_client_id,
        v_seller_id,
        current_date,
        'paid',

        concat_ws(
            ' | ',
            'Venda manual presencial - cliente recém-cadastrado',

            case
                when v_catalog_id is not null
                    then 'Catálogo: ' || v_catalog_id
            end,

            'Pagamento: Dinheiro'
        ),

        v_total_cost,
        v_subtotal,
        v_discount_amount,
        v_total_amount,
        v_total_profit,
        v_margin_percent,
        0,
        0,
        null,

        case
            when v_include_discount
             and v_discount_type = 'fixed'
                then 'FIXED'

            when v_include_discount
                then 'PERCENTAGE'

            else null
        end,

        case
            when v_include_discount
                then round(v_discount_input, 2)

            else 0
        end,

        v_discount_amount,
        v_now,
        v_now
    )
    returning id
      into v_sale_order_id;


    ---------------------------------------------------------------------------
    -- ITENS + BAIXA DE ESTOQUE + MOVIMENTAÇÃO
    ---------------------------------------------------------------------------
    for v_item in

        select value
          from jsonb_array_elements(v_items)

    loop

        v_product_id :=
            (v_item->>'product_id')::bigint;

        v_quantity :=
            (v_item->>'quantity')::numeric;

        v_unit_price :=
            (v_item->>'unit_price')::numeric;

        v_unit_cost :=
            (v_item->>'unit_cost')::numeric;

        v_item_subtotal :=
            (v_item->>'subtotal')::numeric;

        v_item_total_cost :=
            (v_item->>'total_cost')::numeric;


        v_item_discount :=
            case
                when v_subtotal > 0 then

                    round(
                        v_discount_amount *
                        v_item_subtotal /
                        v_subtotal,
                        2
                    )

                else 0
            end;


        v_item_total_amount :=
            round(
                v_item_subtotal - v_item_discount,
                2
            );


        v_item_profit :=
            round(
                v_item_total_amount - v_item_total_cost,
                2
            );


        v_item_margin :=
            case
                when v_item_total_amount > 0 then

                    round(
                        v_item_profit /
                        v_item_total_amount *
                        100,
                        4
                    )

                else 0
            end;


        insert into orders.sale_order_items (
            sale_order_id,
            product_id,
            quantity,
            unit_price,
            created_at,
            unit_cost,
            seller_id,
            margin_value,
            total_cost,
            subtotal,
            discount,
            total_amount,
            total_profit,
            margin_percent
        )
        values (
            v_sale_order_id,
            v_product_id,
            v_quantity,
            v_unit_price,
            v_now,
            v_unit_cost,
            v_seller_id,
            v_item_profit,
            v_item_total_cost,
            v_item_subtotal,
            v_item_discount,
            v_item_total_amount,
            v_item_profit,
            v_item_margin
        );


        update inventory.stock_balances
           set quantity = quantity - v_quantity,
               updated_at = v_now
         where product_id = v_product_id
           and quantity >= v_quantity;


        if not found then

            raise exception
                'OUT_OF_STOCK: Falha ao baixar estoque do produto %.',
                v_product_id;

        end if;


        insert into inventory.stock_movements (
            product_id,
            movement_type_id,
            reference_id,
            reference_type,
            user_id,
            quantity,
            unit_cost,
            notes,
            moved_at,
            created_at
        )
        values (
            v_product_id,
            2,
            v_sale_order_id,
            'sale_order',
            v_user_id,
            -abs(v_quantity),
            v_unit_cost,
            'Venda manual presencial - cliente recém-cadastrado - pagamento em Dinheiro',
            v_now,
            v_now
        );

    end loop;


    ---------------------------------------------------------------------------
    -- PAGAMENTO
    ---------------------------------------------------------------------------
    insert into orders.abacatepay_payments (
        sale_order_id,
        abacate_payment_id,
        external_id,
        payment_method,
        status,
        subtotal,
        shipping_value,
        fee_value,
        total_amount,
        checkout_url,
        raw_create_response,
        raw_webhook_response,
        paid_at,
        created_at,
        updated_at,
        payment_type,
        payment_status,
        request_payload,
        abacate_items,
        stock_deducted_at,
        processed_at,
        br_code,
        br_code_base64,
        include_insurance,
        insurance_percent,
        insurance_value,
        base_amount
    )
    values (
        v_sale_order_id,
        null,
        v_external_id,
        'Dinheiro',
        'paid',
        v_subtotal,
        0,
        0,
        v_total_amount,
        null,
        null,
        null,
        v_now,
        v_now,
        v_now,
        'cash',
        'paid',

        jsonb_build_object(
            'source',
                'manual_sale_registered_client',

            'payment_method',
                'Dinheiro',

            'catalog_id',
                v_catalog_id,

            'client_id',
                v_client_id,

            'seller_id',
                v_seller_id,

            'seller_user_id',
                v_user_id,

            'user_phone',
                v_user_phone,

            'include_discount',
                v_include_discount,

            'discount_type',
                case
                    when v_include_discount
                        then v_discount_type
                    else null
                end,

            'discount_value',
                case
                    when v_include_discount
                        then v_discount_input
                    else 0
                end,

            'discount_amount',
                v_discount_amount,

            'idempotency_key',
                v_idempotency_key
        ),

        v_items,
        v_now,
        v_now,
        null,
        null,
        v_include_insurance,
        v_insurance_rate,
        v_insurance_value,
        v_insurance_base_value
    )
    returning id
      into v_payment_id;


    ---------------------------------------------------------------------------
    -- RETORNO
    ---------------------------------------------------------------------------
    return jsonb_build_object(
        'sale_order_id',
            v_sale_order_id,

        'status',
            'paid',

        'payment_id',
            v_payment_id,

        'payment_type',
            'Dinheiro',

        'client_id',
            v_client_id,

        'seller_id',
            v_seller_id,

        'seller_user_id',
            v_user_id,

        'subtotal',
            v_subtotal,

        'discount_value',
            v_discount_amount,

        'shipping_value',
            0,

        'insurance_base_value',
            v_insurance_base_value,

        'insurance_rate',
            v_insurance_rate,

        'insurance_value',
            v_insurance_value,

        'total_amount',
            v_total_amount,

        'items',
            (
                select coalesce(
                    jsonb_agg(
                        jsonb_build_object(
                            'product_id',
                                (response_item->>'product_id')::bigint,

                            'quantity',
                                (response_item->>'quantity')::numeric,

                            'unit_price',
                                round(
                                    (response_item->>'unit_price')::numeric,
                                    2
                                ),

                            'subtotal',
                                round(
                                    (response_item->>'subtotal')::numeric,
                                    2
                                ),

                            'total_price',
                                round(
                                    (
                                        (response_item->>'quantity')::numeric *
                                        (response_item->>'unit_price')::numeric
                                    ),
                                    2
                                )
                        )
                    ),
                    '[]'::jsonb
                )
                  from jsonb_array_elements(v_items) response_item
            ),

        'created_at',
            v_now,

        'idempotent',
            false
    );


exception
    when others then

        v_error_message :=
            regexp_replace(
                sqlerrm,
                '^[A-Z_]+:\s*',
                ''
            );


        v_error_code :=
            case
                when sqlerrm like 'OUT_OF_STOCK:%'
                    then 'OUT_OF_STOCK'

                when sqlerrm like 'INVALID_DISCOUNT:%'
                    then 'INVALID_DISCOUNT'

                when sqlerrm like 'INVALID_INSURANCE:%'
                    then 'INVALID_INSURANCE'

                when sqlerrm like 'UNAUTHORIZED:%'
                    then 'UNAUTHORIZED'

                else 'VALIDATION_ERROR'
            end;


        return jsonb_build_object(
            'message',
                v_error_message,

            'code',
                v_error_code
        );

end;
$_$;


--
-- Name: save_manual_sale_shipping(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.save_manual_sale_shipping(payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'orders'
    AS $$
declare
    v_sale_order_id bigint;

    v_status text;

    v_tracking_code text;
    v_tracking_url text;
    v_carrier_name text;

    v_melhor_envio_order_id text;
    v_melhor_envio_protocol text;
    v_melhor_envio_purchase_id text;
    v_melhor_envio_self_tracking text;

    v_label_pdf_url text;
    v_label_jpeg_url text;
    v_label_zpl_url text;

    v_shipping_value numeric;

    v_raw_response jsonb;

    v_tracking_id bigint;
begin
    ---------------------------------------------------------------------------
    -- PAYLOAD
    ---------------------------------------------------------------------------

    if payload is null
       or jsonb_typeof(payload) <> 'object' then
        raise exception
            'VALIDATION_ERROR: payload inválido';
    end if;

    v_sale_order_id :=
        nullif(payload->>'sale_order_id', '')::bigint;

    v_status :=
        coalesce(
            nullif(payload->>'status', ''),
            'generated'
        );

    v_tracking_code :=
        nullif(payload->>'tracking_code', '');

    v_tracking_url :=
        nullif(payload->>'tracking_url', '');

    v_carrier_name :=
        nullif(payload->>'carrier_name', '');

    v_melhor_envio_order_id :=
        nullif(payload->>'melhor_envio_order_id', '');

    v_melhor_envio_protocol :=
        nullif(payload->>'melhor_envio_protocol', '');

    v_melhor_envio_purchase_id :=
        nullif(payload->>'melhor_envio_purchase_id', '');

    v_melhor_envio_self_tracking :=
        nullif(payload->>'melhor_envio_self_tracking', '');

    v_label_pdf_url :=
        nullif(payload->>'label_pdf_url', '');

    v_label_jpeg_url :=
        nullif(payload->>'label_jpeg_url', '');

    v_label_zpl_url :=
        nullif(payload->>'label_zpl_url', '');

    v_shipping_value :=
        round(
            coalesce(
                nullif(payload->>'shipping_value', '')::numeric,
                0
            ),
            2
        );

    v_raw_response :=
        coalesce(
            payload->'raw_response',
            '{}'::jsonb
        );

    ---------------------------------------------------------------------------
    -- VALIDAÇÕES
    ---------------------------------------------------------------------------

    if v_sale_order_id is null then
        raise exception
            'VALIDATION_ERROR: sale_order_id é obrigatório';
    end if;

    if not exists (
        select 1
        from orders.sale_orders so
        where so.id = v_sale_order_id
    ) then
        raise exception
            'VALIDATION_ERROR: pedido não encontrado';
    end if;

    if v_shipping_value < 0 then
        raise exception
            'VALIDATION_ERROR: shipping_value inválido';
    end if;

    ---------------------------------------------------------------------------
    -- ATUALIZA VALOR DO FRETE NO PEDIDO
    ---------------------------------------------------------------------------

    update orders.sale_orders
       set shipping_value = v_shipping_value,
           updated_at = now()
     where id = v_sale_order_id;

    ---------------------------------------------------------------------------
    -- EVITA DUPLICAR REGISTRO DO MESMO ENVIO
    ---------------------------------------------------------------------------

    select sot.id
      into v_tracking_id
      from orders.sale_order_tracking sot
     where sot.sale_order_id = v_sale_order_id
     order by sot.id desc
     limit 1;

    if v_tracking_id is null then

        insert into orders.sale_order_tracking (
            sale_order_id,
            status,

            tracking_code,
            tracking_url,
            carrier_name,

            occurrence_at,
            description,
            created_at,

            melhor_envio_order_id,
            melhor_envio_protocol,
            melhor_envio_purchase_id,
            melhor_envio_self_tracking,

            label_pdf_url,
            label_jpeg_url,
            label_zpl_url,

            raw_response
        )
        values (
            v_sale_order_id,
            v_status,

            v_tracking_code,
            v_tracking_url,
            v_carrier_name,

            now(),

            case
                when v_tracking_code is not null
                    then 'Etiqueta gerada e rastreio disponível'
                else
                    'Etiqueta gerada pelo Melhor Envio'
            end,

            now(),

            v_melhor_envio_order_id,
            v_melhor_envio_protocol,
            v_melhor_envio_purchase_id,
            v_melhor_envio_self_tracking,

            v_label_pdf_url,
            v_label_jpeg_url,
            v_label_zpl_url,

            v_raw_response
        )
        returning id
        into v_tracking_id;

    else

        update orders.sale_order_tracking
           set status = v_status,

               tracking_code = v_tracking_code,
               tracking_url = v_tracking_url,
               carrier_name = v_carrier_name,

               occurrence_at = now(),

               description =
                   case
                       when v_tracking_code is not null
                           then 'Etiqueta gerada e rastreio disponível'
                       else
                           'Etiqueta gerada pelo Melhor Envio'
                   end,

               melhor_envio_order_id =
                   v_melhor_envio_order_id,

               melhor_envio_protocol =
                   v_melhor_envio_protocol,

               melhor_envio_purchase_id =
                   v_melhor_envio_purchase_id,

               melhor_envio_self_tracking =
                   v_melhor_envio_self_tracking,

               label_pdf_url =
                   v_label_pdf_url,

               label_jpeg_url =
                   v_label_jpeg_url,

               label_zpl_url =
                   v_label_zpl_url,

               raw_response =
                   v_raw_response

         where id = v_tracking_id;

    end if;

    ---------------------------------------------------------------------------
    -- RETORNO
    ---------------------------------------------------------------------------

    return jsonb_build_object(
        'success', true,

        'sale_order_id',
            v_sale_order_id,

        'tracking_id',
            v_tracking_id,

        'status',
            v_status,

        'shipping_value',
            v_shipping_value,

        'tracking_code',
            v_tracking_code,

        'tracking_url',
            v_tracking_url,

        'carrier_name',
            v_carrier_name,

        'melhor_envio_order_id',
            v_melhor_envio_order_id,

        'label_pdf_url',
            v_label_pdf_url
    );

exception
    when others then
        return jsonb_build_object(
            'success', false,
            'message', sqlerrm
        );
end;
$$;


--
-- Name: save_melhor_envio_shipping_response(bigint, jsonb, jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.save_melhor_envio_shipping_response(p_sale_order_id bigint, p_selected_quote jsonb, p_cart_response jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
DECLARE
  v_tracking_id bigint;

  v_order jsonb;
  v_tracking_response jsonb;
  v_order_id text;

  v_tracking_code text;
  v_self_tracking text;
  v_tracking_url text;

  v_label_pdf_url text;
  v_label_jpeg_url text;
  v_label_zpl_url text;

  v_carrier_name text;
  v_status text;
BEGIN
  v_order := p_cart_response->'order';
  v_tracking_response := p_cart_response->'tracking_response';

  v_order_id := COALESCE(
    v_order->>'id',
    p_cart_response->>'id'
  );

  v_tracking_code := COALESCE(
    p_cart_response->>'tracking_code',
    v_order->>'tracking',
    v_tracking_response->v_order_id->>'tracking'
  );

  v_self_tracking := COALESCE(
    v_order->>'self_tracking',
    v_tracking_response->v_order_id->>'melhorenvio_tracking'
  );

  v_carrier_name := COALESCE(
    p_selected_quote->'company'->>'name',
    v_order->'service'->'company'->>'name'
  );

  v_status := COALESCE(
    v_order->>'status',
    v_tracking_response->v_order_id->>'status',
    'created'
  );

  v_tracking_url := CASE
    WHEN v_tracking_code IS NOT NULL
      THEN 'https://www.melhorrastreio.com.br/rastreio/' || v_tracking_code
    ELSE NULL
  END;

  v_label_pdf_url := COALESCE(
    v_order->'files'->'1'->>'pdf',
    v_order->'files'->'dace'->>'pdf',
    v_order->'files'->'dace'->>'fullPdf'
  );

  v_label_jpeg_url := COALESCE(
    v_order->'files'->'1'->>'jpeg',
    v_order->'files'->'dace'->>'jpeg'
  );

  v_label_zpl_url := COALESCE(
    v_order->'files'->'1'->>'zpl',
    v_order->'files'->'dace'->>'zpl'
  );

  INSERT INTO orders.sale_order_tracking (
    sale_order_id,
    status,
    tracking_code,
    tracking_url,
    carrier_name,
    shipped_at,
    delivered_at,
    occurrence_at,
    description,

    melhor_envio_order_id,
    melhor_envio_protocol,
    melhor_envio_purchase_id,
    melhor_envio_self_tracking,
    label_pdf_url,
    label_jpeg_url,
    label_zpl_url,
    raw_response
  )
  VALUES (
    p_sale_order_id,
    v_status,
    v_tracking_code,
    v_tracking_url,
    v_carrier_name,
    NULLIF(v_order->>'posted_at', '')::timestamptz,
    NULLIF(v_order->>'delivered_at', '')::timestamptz,
    now(),
    CASE
      WHEN v_tracking_code IS NOT NULL THEN 'Etiqueta Melhor Envio gerada com rastreio.'
      ELSE 'Envio Melhor Envio criado, aguardando rastreio.'
    END,

    v_order_id,
    v_order->>'protocol',
    v_order->>'purchase_id',
    v_self_tracking,
    v_label_pdf_url,
    v_label_jpeg_url,
    v_label_zpl_url,
    p_cart_response
  )
  RETURNING id INTO v_tracking_id;

  UPDATE orders.sale_orders
  SET
    status = CASE
      WHEN v_tracking_code IS NOT NULL THEN 'em_transito'
      ELSE status
    END,
    updated_at = now()
  WHERE id = p_sale_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'tracking_id', v_tracking_id,
    'sale_order_id', p_sale_order_id,
    'carrier_name', v_carrier_name,
    'tracking_code', v_tracking_code,
    'tracking_url', v_tracking_url,
    'melhor_envio_order_id', v_order_id,
    'melhor_envio_self_tracking', v_self_tracking,
    'label_pdf_url', v_label_pdf_url
  );
END;
$$;


--
-- Name: toggle_label_printed(bigint); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.toggle_label_printed(p_sale_order_id bigint) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
  DECLARE
    v_tracking_id BIGINT;
    v_current     TIMESTAMPTZ;
    v_new         TIMESTAMPTZ;
  BEGIN
    SELECT id, label_printed_at
    INTO v_tracking_id, v_current
    FROM orders.sale_order_tracking
    WHERE sale_order_id = p_sale_order_id
    ORDER BY created_at DESC
    LIMIT 1;

    IF v_tracking_id IS NULL THEN
      RAISE EXCEPTION 'Tracking não encontrado para sale_order_id %', p_sale_order_id;
    END IF;

    v_new := CASE WHEN v_current IS NULL THEN now() ELSE NULL END;

    UPDATE orders.sale_order_tracking
    SET label_printed_at = v_new
    WHERE id = v_tracking_id;

    RETURN v_new;
  END;
  $$;


--
-- Name: trigger_process_athlete_acquisition(); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.trigger_process_athlete_acquisition() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'contacts', 'public'
    AS $$
DECLARE
  v_error_message text;
  v_error_detail text;
  v_error_hint text;
  v_error_context text;
BEGIN

  -- Só processa quando o pagamento estiver realmente pago e processado
  IF NEW.payment_status = 'paid'
     AND NEW.processed_at IS NOT NULL
  THEN

    -- Evita processamento desnecessário em updates comuns
    IF TG_OP = 'INSERT'
       OR OLD.payment_status IS DISTINCT FROM 'paid'
       OR OLD.processed_at IS NULL
    THEN

      BEGIN

        PERFORM contacts.process_athlete_acquisition_sale(
          NEW.sale_order_id::text
        );

      EXCEPTION
        WHEN OTHERS THEN

          GET STACKED DIAGNOSTICS
            v_error_message = MESSAGE_TEXT,
            v_error_detail = PG_EXCEPTION_DETAIL,
            v_error_hint = PG_EXCEPTION_HINT,
            v_error_context = PG_EXCEPTION_CONTEXT;

          INSERT INTO contacts.athlete_attribution_errors (
            sale_order_id,
            payment_id,
            error_message,
            error_detail,
            error_hint,
            error_context
          )
          VALUES (
            NEW.sale_order_id,
            NEW.id,
            v_error_message,
            v_error_detail,
            v_error_hint,
            v_error_context
          );

          -- Não dá RAISE.
          -- O pagamento continua normalmente.
      END;

    END IF;

  END IF;

  RETURN NEW;
END;
$$;


--
-- Name: upsert_shipping_rates_bulk(jsonb); Type: FUNCTION; Schema: orders; Owner: -
--

CREATE FUNCTION orders.upsert_shipping_rates_bulk(p_items jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
declare
  v_item jsonb;
  v_count integer := 0;

  v_uf char(2);
  v_city text;
  v_cep text;
  v_shipping_value numeric;
  v_carrier_name text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items precisa ser um array JSON';
  end if;

  for v_item in
    select value
    from jsonb_array_elements(p_items)
  loop
    v_uf := upper(trim(v_item ->> 'uf'))::char(2);
    v_city := trim(v_item ->> 'city');
    v_cep := regexp_replace(coalesce(v_item ->> 'cep', ''), '\D', '', 'g');
    v_shipping_value := nullif(v_item ->> 'shipping_value', '')::numeric;
    v_carrier_name := trim(v_item ->> 'carrier_name');

    if v_uf is null or length(trim(v_uf)) <> 2 then
      raise exception 'UF inválida no item: %', v_item;
    end if;

    if v_city is null or v_city = '' then
      raise exception 'Cidade obrigatória no item: %', v_item;
    end if;

    if v_cep is null or length(v_cep) <> 8 then
      raise exception 'CEP inválido no item: %', v_item;
    end if;

    if v_shipping_value is null or v_shipping_value < 0 then
      raise exception 'Valor de frete inválido no item: %', v_item;
    end if;

    if v_carrier_name is null or v_carrier_name = '' then
      raise exception 'Transportadora obrigatória no item: %', v_item;
    end if;

    insert into orders.shipping_rates (
      uf,
      city,
      cep,
      shipping_value,
      carrier_name
    )
    values (
      v_uf,
      v_city,
      v_cep,
      v_shipping_value,
      v_carrier_name
    )
    on conflict (uf, city, cep, carrier_name)
    do update set
      shipping_value = excluded.shipping_value,
      updated_at = now();

    v_count := v_count + 1;
  end loop;

  return jsonb_build_object(
    'success', true,
    'processed', v_count
  );
end;
$$;


--
-- Name: validate_session(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_session() RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select jsonb_build_object(
    'valid', true,
    'message', 'Session válida'
  );
$$;


--
-- Name: users; Type: TABLE; Schema: sessions_hub; Owner: -
--

CREATE TABLE sessions_hub.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    failed_attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone
);


--
-- Name: create_user(text, text); Type: FUNCTION; Schema: sessions_hub; Owner: -
--

CREATE FUNCTION sessions_hub.create_user(p_email text, p_password text) RETURNS sessions_hub.users
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'sessions_hub', 'public'
    AS $$
declare
  v_user sessions_hub.users;
begin
  if p_email is null or p_password is null then
    raise exception 'email and password are required';
  end if;

  insert into sessions_hub.users (
    email,
    password_hash
  )
  values (
    lower(trim(p_email)),
    extensions.crypt(p_password, extensions.gen_salt('bf'))
  )
  returning * into v_user;

  return v_user;

exception
  when unique_violation then
    raise exception 'user already exists';
end;
$$;


--
-- Name: login_user(text, text, inet, text); Type: FUNCTION; Schema: sessions_hub; Owner: -
--

CREATE FUNCTION sessions_hub.login_user(p_email text, p_password text, p_ip_address inet DEFAULT NULL::inet, p_user_agent text DEFAULT NULL::text) RETURNS TABLE(success boolean, message text, session_id uuid, user_id uuid, access_token text, refresh_token text, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$declare
  v_user sessions_hub.users;
  v_access_token text;
  v_refresh_token text;
  v_access_token_hash text;
  v_refresh_token_hash text;
  v_session_id uuid;
  v_expires_at timestamptz;
  v_now timestamptz := now();
  v_new_failed_attempts integer;
begin
  if p_email is null or p_password is null then
    return query
    select
      false,
      'email and password are required',
      null::uuid,
      null::uuid,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  select *
    into v_user
  from sessions_hub.users
  where email = lower(trim(p_email))
  for update;

  if v_user.id is null then
    return query
    select
      false,
      'invalid credentials',
      null::uuid,
      null::uuid,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  if not v_user.is_active then
    return query
    select
      false,
      'user is inactive',
      null::uuid,
      v_user.id,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  if v_user.locked_until is not null and v_user.locked_until > v_now then
    return query
    select
      false,
      'too many attempts, try later',
      null::uuid,
      v_user.id,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  if v_user.password_hash <> extensions.crypt(p_password, v_user.password_hash) then
    v_new_failed_attempts := v_user.failed_attempts + 1;

    update sessions_hub.users
       set failed_attempts = v_new_failed_attempts,
           locked_until = case
             when v_new_failed_attempts >= 5 then v_now + interval '15 minutes'
             else null
           end,
           updated_at = v_now
     where id = v_user.id;

    return query
    select
      false,
      case
        when v_new_failed_attempts >= 5 then 'too many attempts, try later'
        else 'invalid credentials'
      end,
      null::uuid,
      v_user.id,
      null::text,
      null::text,
      null::timestamptz;
    return;
  end if;

  update sessions_hub.users
     set failed_attempts = 0,
         locked_until = null,
         last_login_at = v_now,
         updated_at = v_now
   where id = v_user.id;

  v_access_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_refresh_token := encode(extensions.gen_random_bytes(32), 'hex');

  v_access_token_hash := encode(extensions.digest(v_access_token, 'sha256'), 'hex');
  v_refresh_token_hash := encode(extensions.digest(v_refresh_token, 'sha256'), 'hex');

  v_session_id := extensions.gen_random_uuid();
  v_expires_at := v_now + interval '2 hours';

  insert into sessions_hub.sessions (
    id,
    user_id,
    access_token_hash,
    refresh_token_hash,
    expires_at,
    ip_address,
    user_agent
  )
  values (
    v_session_id,
    v_user.id,
    v_access_token_hash,
    v_refresh_token_hash,
    v_expires_at,
    p_ip_address,
    p_user_agent
  );

  insert into sessions_hub.auth_events (
    user_id,
    session_id,
    event_type,
    ip_address,
    user_agent
  )
  values (
    v_user.id,
    v_session_id,
    'login',
    p_ip_address,
    p_user_agent
  );

  return query
  select
    true,
    'login successful',
    v_session_id,
    v_user.id,
    v_access_token,
    v_refresh_token,
    v_expires_at;
end;$$;


--
-- Name: logout(text); Type: FUNCTION; Schema: sessions_hub; Owner: -
--

CREATE FUNCTION sessions_hub.logout(p_access_token text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'sessions_hub', 'public'
    AS $$
declare
  v_session sessions_hub.sessions;
begin
  if p_access_token is null then
    raise exception 'access token is required';
  end if;

  select *
    into v_session
  from sessions_hub.sessions
  where access_token_hash = encode(extensions.digest(p_access_token, 'sha256'), 'hex')
    and is_revoked = false;

  if v_session.id is null then
    return false;
  end if;

  update sessions_hub.sessions
     set is_revoked = true,
         revoked_at = now(),
         updated_at = now()
   where id = v_session.id;

  insert into sessions_hub.auth_events (
    user_id,
    session_id,
    event_type
  )
  values (
    v_session.user_id,
    v_session.id,
    'logout'
  );

  return true;
end;
$$;


--
-- Name: refresh_session(text, inet, text); Type: FUNCTION; Schema: sessions_hub; Owner: -
--

CREATE FUNCTION sessions_hub.refresh_session(p_refresh_token text, p_ip_address inet DEFAULT NULL::inet, p_user_agent text DEFAULT NULL::text) RETURNS TABLE(session_id uuid, user_id uuid, access_token text, refresh_token text, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'sessions_hub', 'public'
    AS $$
declare
  v_session sessions_hub.sessions;
  v_access_token text;
  v_refresh_token text;
  v_access_token_hash text;
  v_refresh_token_hash text;
  v_now timestamptz := now();
begin
  if p_refresh_token is null then
    raise exception 'refresh token is required';
  end if;

  select *
    into v_session
  from sessions_hub.sessions
  where refresh_token_hash = encode(extensions.digest(p_refresh_token, 'sha256'), 'hex')
    and is_revoked = false
    and expires_at > v_now;

  if v_session.id is null then
    raise exception 'invalid refresh token';
  end if;

  v_access_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_refresh_token := encode(extensions.gen_random_bytes(32), 'hex');

  v_access_token_hash := encode(extensions.digest(v_access_token, 'sha256'), 'hex');
  v_refresh_token_hash := encode(extensions.digest(v_refresh_token, 'sha256'), 'hex');

  update sessions_hub.sessions
     set access_token_hash = v_access_token_hash,
         refresh_token_hash = v_refresh_token_hash,
         updated_at = v_now,
         expires_at = v_now + interval '7 days',
         ip_address = coalesce(p_ip_address, ip_address),
         user_agent = coalesce(p_user_agent, user_agent)
   where id = v_session.id;

  insert into sessions_hub.auth_events (
    user_id,
    session_id,
    event_type,
    ip_address,
    user_agent,
    metadata
  )
  values (
    v_session.user_id,
    v_session.id,
    'login',
    p_ip_address,
    p_user_agent,
    jsonb_build_object('type', 'refresh')
  );

  return query
  select
    v_session.id,
    v_session.user_id,
    v_access_token,
    v_refresh_token,
    v_now + interval '7 days';
end;
$$;


--
-- Name: revoke_all_sessions(); Type: FUNCTION; Schema: sessions_hub; Owner: -
--

CREATE FUNCTION sessions_hub.revoke_all_sessions() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'sessions_hub', 'public'
    AS $$
declare
  v_count integer;
begin
  update sessions_hub.sessions
     set is_revoked = true,
         revoked_at = now(),
         updated_at = now()
   where is_revoked = false;

  get diagnostics v_count = row_count;

  insert into sessions_hub.auth_events (
    event_type,
    metadata
  )
  values (
    'logout_all',
    jsonb_build_object('revoked_sessions', v_count)
  );

  return v_count;
end;
$$;


--
-- Name: validate_session(text); Type: FUNCTION; Schema: sessions_hub; Owner: -
--

CREATE FUNCTION sessions_hub.validate_session(p_access_token text) RETURNS TABLE(session_id uuid, user_id uuid, email text, is_active boolean, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'sessions_hub', 'public'
    AS $$
declare
  v_token text;
begin
  if p_access_token is null or trim(p_access_token) = '' then
    raise exception 'access token is required';
  end if;

  v_token := trim(p_access_token);

  if lower(left(v_token, 7)) = 'bearer ' then
    v_token := substr(v_token, 8);
  end if;

  return query
  select
    s.id,
    u.id,
    u.email,
    u.is_active,
    s.expires_at
  from sessions_hub.sessions s
  join sessions_hub.users u
    on u.id = s.user_id
  where s.access_token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex')
    and s.is_revoked = false
    and s.expires_at > now()
    and u.is_active = true
  limit 1;

  if not found then
    raise exception 'invalid or expired session';
  end if;
end;
$$;


--
-- Name: abacatepay_products; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.abacatepay_products (
    id bigint NOT NULL,
    product_id bigint NOT NULL,
    abacate_product_id text NOT NULL,
    abacate_external_id text NOT NULL,
    name text NOT NULL,
    description text,
    image_url text,
    price_cents integer NOT NULL,
    currency text DEFAULT 'BRL'::text NOT NULL,
    is_current boolean DEFAULT true NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    raw_response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT abacatepay_products_price_cents_check CHECK ((price_cents >= 1))
);


--
-- Name: abacatepay_products_id_seq; Type: SEQUENCE; Schema: catalog; Owner: -
--

ALTER TABLE catalog.abacatepay_products ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME catalog.abacatepay_products_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: abacatepay_shipping_products; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.abacatepay_shipping_products (
    id bigint NOT NULL,
    shipping_value numeric(12,2) NOT NULL,
    price_cents integer NOT NULL,
    abacate_product_id text NOT NULL,
    abacate_external_id text NOT NULL,
    is_current boolean DEFAULT true NOT NULL,
    raw_response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: abacatepay_shipping_products_id_seq; Type: SEQUENCE; Schema: catalog; Owner: -
--

ALTER TABLE catalog.abacatepay_shipping_products ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME catalog.abacatepay_shipping_products_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: brands; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.brands (
    id bigint NOT NULL,
    name text NOT NULL,
    description text,
    logo_url text,
    is_active boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: brands_id_seq; Type: SEQUENCE; Schema: catalog; Owner: -
--

ALTER TABLE catalog.brands ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME catalog.brands_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: meta_catalog_products; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.meta_catalog_products (
    product_id bigint NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    availability text DEFAULT 'in stock'::text NOT NULL,
    condition text DEFAULT 'new'::text NOT NULL,
    price text NOT NULL,
    link text NOT NULL,
    image_link text NOT NULL,
    brand text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT meta_catalog_products_availability_check CHECK ((availability = ANY (ARRAY['in stock'::text, 'out of stock'::text]))),
    CONSTRAINT meta_catalog_products_condition_check CHECK ((condition = 'new'::text))
);


--
-- Name: product_embedding; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.product_embedding (
    product_id bigint NOT NULL,
    description text,
    embedding extensions.vector NOT NULL,
    price numeric DEFAULT 0 NOT NULL,
    brand_name text
);


--
-- Name: product_groups; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.product_groups (
    name text NOT NULL,
    description text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    id bigint NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: product_groups_id_seq; Type: SEQUENCE; Schema: catalog; Owner: -
--

ALTER TABLE catalog.product_groups ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME catalog.product_groups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: product_replenishment; Type: TABLE; Schema: catalog; Owner: -
--

CREATE TABLE catalog.product_replenishment (
    product_id bigint NOT NULL,
    interval_days integer,
    cadence_label text,
    reminder_lead_days integer DEFAULT 7,
    is_recurring boolean DEFAULT true,
    notes text,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT product_replenishment_interval_positive CHECK (((interval_days IS NULL) OR (interval_days > 0))),
    CONSTRAINT product_replenishment_lead_nonneg CHECK ((reminder_lead_days >= 0))
);


--
-- Name: TABLE product_replenishment; Type: COMMENT; Schema: catalog; Owner: -
--

COMMENT ON TABLE catalog.product_replenishment IS 'Intervalo padrao de reposicao por produto/SKU. Base de referencia para lembretes de recompra.';


--
-- Name: products_id_seq; Type: SEQUENCE; Schema: catalog; Owner: -
--

ALTER TABLE catalog.products ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME catalog.products_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: athlete_attribution_errors; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.athlete_attribution_errors (
    id bigint NOT NULL,
    sale_order_id bigint,
    payment_id bigint,
    error_message text NOT NULL,
    error_detail text,
    error_hint text,
    error_context text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: athlete_attribution_errors_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athlete_attribution_errors ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.athlete_attribution_errors_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: athlete_leads_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athlete_leads ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.athlete_leads_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: athlete_sale_attributions; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.athlete_sale_attributions (
    id bigint NOT NULL,
    athlete_id bigint NOT NULL,
    athlete_lead_id bigint,
    sale_order_id bigint NOT NULL,
    client_id bigint NOT NULL,
    phone text NOT NULL,
    sale_amount numeric DEFAULT 0 NOT NULL,
    sold_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attribution_source text DEFAULT 'automatic'::text NOT NULL,
    notes text,
    attribution_type text DEFAULT 'manual'::text NOT NULL,
    override_reason text,
    CONSTRAINT athlete_sale_attributions_attribution_source_check CHECK ((attribution_source = ANY (ARRAY['automatic'::text, 'manual'::text]))),
    CONSTRAINT athlete_sale_attributions_lead_required_check CHECK (((attribution_type = 'manual_override'::text) OR (athlete_lead_id IS NOT NULL))),
    CONSTRAINT athlete_sale_attributions_override_reason_check CHECK (((attribution_type <> 'manual_override'::text) OR (NULLIF(btrim(COALESCE(override_reason, ''::text)), ''::text) IS NOT NULL))),
    CONSTRAINT athlete_sale_attributions_type_check CHECK ((attribution_type = ANY (ARRAY['automatic'::text, 'manual'::text, 'manual_override'::text])))
);


--
-- Name: athlete_sale_attributions_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athlete_sale_attributions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.athlete_sale_attributions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: athletes_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athletes ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.athletes_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: clients_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.clients ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.clients_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: contact_types_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.contact_types ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.contact_types_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: partner_agreements; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.partner_agreements (
    id bigint NOT NULL,
    partner_id bigint NOT NULL,
    total_amount numeric(12,2) NOT NULL,
    starts_at date,
    ends_at date,
    status text DEFAULT 'active'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT partner_agreements_status_check CHECK ((status = ANY (ARRAY['active'::text, 'completed'::text, 'cancelled'::text]))),
    CONSTRAINT partner_agreements_total_amount_check CHECK ((total_amount >= (0)::numeric))
);


--
-- Name: partner_agreements_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.partner_agreements ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.partner_agreements_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: partner_payment_items; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.partner_payment_items (
    id bigint NOT NULL,
    partner_payment_id bigint NOT NULL,
    product_id bigint NOT NULL,
    quantity numeric NOT NULL,
    unit_cost numeric(12,2) NOT NULL,
    total_cost numeric(12,2) GENERATED ALWAYS AS ((quantity * unit_cost)) STORED,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT partner_payment_items_quantity_check CHECK ((quantity > (0)::numeric)),
    CONSTRAINT partner_payment_items_unit_cost_check CHECK ((unit_cost >= (0)::numeric))
);


--
-- Name: partner_payment_items_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.partner_payment_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.partner_payment_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: partner_payments; Type: TABLE; Schema: contacts; Owner: -
--

CREATE TABLE contacts.partner_payments (
    id bigint NOT NULL,
    partner_id bigint NOT NULL,
    payment_type text NOT NULL,
    amount numeric(12,2) NOT NULL,
    status text DEFAULT 'completed'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    agreement_id bigint NOT NULL,
    cash_account_id bigint,
    financial_transaction_id bigint,
    CONSTRAINT partner_payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT partner_payments_payment_type_check CHECK ((payment_type = ANY (ARRAY['product'::text, 'cash'::text]))),
    CONSTRAINT partner_payments_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'completed'::text, 'cancelled'::text])))
);


--
-- Name: partner_payments_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.partner_payments ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.partner_payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: sellers_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.sellers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.sellers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: suppliers_id_seq; Type: SEQUENCE; Schema: contacts; Owner: -
--

ALTER TABLE contacts.suppliers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME contacts.suppliers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: accounts; Type: TABLE; Schema: finance; Owner: -
--

CREATE TABLE finance.accounts (
    id bigint NOT NULL,
    name text NOT NULL,
    account_type text DEFAULT 'cash'::text NOT NULL,
    opening_balance numeric(12,2) DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT accounts_account_type_check CHECK ((account_type = ANY (ARRAY['cash'::text, 'bank'::text, 'wallet'::text, 'other'::text])))
);


--
-- Name: accounts_id_seq; Type: SEQUENCE; Schema: finance; Owner: -
--

ALTER TABLE finance.accounts ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME finance.accounts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: transactions; Type: TABLE; Schema: finance; Owner: -
--

CREATE TABLE finance.transactions (
    id bigint NOT NULL,
    account_id bigint NOT NULL,
    transaction_type text NOT NULL,
    amount numeric(12,2) NOT NULL,
    category text NOT NULL,
    reference_type text,
    reference_id bigint,
    description text,
    user_id uuid,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT transactions_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT transactions_transaction_type_check CHECK ((transaction_type = ANY (ARRAY['in'::text, 'out'::text])))
);


--
-- Name: transactions_id_seq; Type: SEQUENCE; Schema: finance; Owner: -
--

ALTER TABLE finance.transactions ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME finance.transactions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: movement_types_id_seq; Type: SEQUENCE; Schema: inventory; Owner: -
--

ALTER TABLE inventory.movement_types ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME inventory.movement_types_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: stock_balances; Type: TABLE; Schema: inventory; Owner: -
--

CREATE TABLE inventory.stock_balances (
    quantity numeric(14,3) DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    product_id bigint NOT NULL
);


--
-- Name: stock_movements_id_seq; Type: SEQUENCE; Schema: inventory; Owner: -
--

ALTER TABLE inventory.stock_movements ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME inventory.stock_movements_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: abacatepay_order_products; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.abacatepay_order_products (
    id bigint NOT NULL,
    sale_order_id bigint NOT NULL,
    public_code text NOT NULL,
    abacate_product_id text NOT NULL,
    abacate_external_id text NOT NULL,
    name text NOT NULL,
    price_cents integer NOT NULL,
    raw_create_response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    include_insurance boolean DEFAULT false NOT NULL,
    insurance_percent numeric DEFAULT 0 NOT NULL,
    insurance_value numeric DEFAULT 0 NOT NULL,
    base_amount numeric DEFAULT 0 NOT NULL,
    final_amount numeric DEFAULT 0 NOT NULL,
    raw_create_payload jsonb,
    CONSTRAINT abacatepay_order_products_price_cents_check CHECK ((price_cents >= 1))
);


--
-- Name: abacatepay_order_products_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.abacatepay_order_products ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.abacatepay_order_products_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: abacatepay_payments; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.abacatepay_payments (
    id bigint NOT NULL,
    sale_order_id bigint NOT NULL,
    abacate_payment_id text,
    external_id text NOT NULL,
    payment_method text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    subtotal numeric DEFAULT 0 NOT NULL,
    shipping_value numeric DEFAULT 0 NOT NULL,
    fee_value numeric DEFAULT 0 NOT NULL,
    total_amount numeric DEFAULT 0 NOT NULL,
    checkout_url text,
    raw_create_response jsonb,
    raw_webhook_response jsonb,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    payment_type text DEFAULT 'pix'::text NOT NULL,
    payment_status text DEFAULT 'pending'::text NOT NULL,
    request_payload jsonb,
    abacate_items jsonb,
    stock_deducted_at timestamp with time zone,
    processed_at timestamp with time zone,
    br_code text,
    br_code_base64 text,
    include_insurance boolean DEFAULT false NOT NULL,
    insurance_percent numeric DEFAULT 0 NOT NULL,
    insurance_value numeric DEFAULT 0 NOT NULL,
    base_amount numeric DEFAULT 0 NOT NULL,
    include_delivery boolean DEFAULT false NOT NULL,
    delivery_address_id bigint,
    CONSTRAINT abacatepay_payments_payment_status_check CHECK ((payment_status = ANY (ARRAY['pending'::text, 'paid'::text, 'failed'::text, 'cancelled'::text, 'refunded'::text]))),
    CONSTRAINT abacatepay_payments_payment_type_check CHECK ((payment_type = ANY (ARRAY['pix'::text, 'credit_card'::text, 'apple_pay'::text, 'checkout'::text, 'cash'::text])))
);


--
-- Name: abacatepay_payments_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.abacatepay_payments ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.abacatepay_payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: abacatepay_webhook_events; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.abacatepay_webhook_events (
    id bigint NOT NULL,
    webhook_event_id text NOT NULL,
    event_type text NOT NULL,
    api_version integer,
    dev_mode boolean,
    sale_order_id bigint,
    payment_id bigint,
    processed boolean DEFAULT false NOT NULL,
    processing_error text,
    raw_payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone
);


--
-- Name: abacatepay_webhook_events_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.abacatepay_webhook_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.abacatepay_webhook_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: client_product_replenishment; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.client_product_replenishment (
    id bigint NOT NULL,
    client_id bigint NOT NULL,
    product_id bigint NOT NULL,
    last_purchase_date date,
    last_sale_order_id bigint,
    interval_days integer,
    next_expected_date date,
    remind_on date,
    reminder_status text DEFAULT 'pending'::text,
    last_reminded_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT client_product_replenishment_interval_positive CHECK (((interval_days IS NULL) OR (interval_days > 0))),
    CONSTRAINT client_product_replenishment_status_valid CHECK ((reminder_status = ANY (ARRAY['pending'::text, 'sent'::text, 'snoozed'::text, 'converted'::text])))
);


--
-- Name: TABLE client_product_replenishment; Type: COMMENT; Schema: orders; Owner: -
--

COMMENT ON TABLE orders.client_product_replenishment IS 'Reposicao por cliente x produto. Guarda ultima compra, data prevista e status do lembrete de recompra.';


--
-- Name: client_product_replenishment_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.client_product_replenishment ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.client_product_replenishment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: monthly_goals; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.monthly_goals (
    id bigint NOT NULL,
    goal_month date NOT NULL,
    revenue_goal numeric DEFAULT 0 NOT NULL,
    orders_goal integer,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT monthly_goals_goal_month_first_day CHECK ((goal_month = (date_trunc('month'::text, (goal_month)::timestamp with time zone))::date)),
    CONSTRAINT monthly_goals_orders_goal_check CHECK (((orders_goal IS NULL) OR (orders_goal >= 0))),
    CONSTRAINT monthly_goals_revenue_goal_check CHECK ((revenue_goal >= (0)::numeric))
);


--
-- Name: monthly_goals_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.monthly_goals ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.monthly_goals_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: purchase_order_items; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.purchase_order_items (
    id bigint NOT NULL,
    purchase_order_id bigint NOT NULL,
    product_id bigint NOT NULL,
    quantity numeric(14,3) NOT NULL,
    unit_cost numeric(14,2) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    total_cost numeric(14,2) GENERATED ALWAYS AS ((quantity * unit_cost)) STORED,
    CONSTRAINT chk_purchase_cost CHECK ((unit_cost >= (0)::numeric)),
    CONSTRAINT chk_purchase_qty CHECK ((quantity > (0)::numeric))
);


--
-- Name: purchase_order_items_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.purchase_order_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.purchase_order_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: purchase_orders_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.purchase_orders ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.purchase_orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: sale_order_items_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.sale_order_items ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.sale_order_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: sale_order_tracking; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.sale_order_tracking (
    id bigint NOT NULL,
    sale_order_id bigint NOT NULL,
    status text NOT NULL,
    tracking_code text,
    tracking_url text,
    carrier_name text,
    shipped_at timestamp with time zone,
    delivered_at timestamp with time zone,
    occurrence_at timestamp with time zone DEFAULT now() NOT NULL,
    location text,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    melhor_envio_order_id text,
    melhor_envio_protocol text,
    melhor_envio_purchase_id text,
    melhor_envio_self_tracking text,
    label_pdf_url text,
    label_jpeg_url text,
    label_zpl_url text,
    raw_response jsonb,
    label_printed_at timestamp with time zone
);


--
-- Name: sale_order_tracking_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.sale_order_tracking ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.sale_order_tracking_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: sale_orders_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.sale_orders ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.sale_orders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: shipping_rates; Type: TABLE; Schema: orders; Owner: -
--

CREATE TABLE orders.shipping_rates (
    id bigint NOT NULL,
    uf character(2) NOT NULL,
    city text NOT NULL,
    cep text NOT NULL,
    shipping_value numeric(12,2) NOT NULL,
    carrier_name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT shipping_rates_cep_digits_check CHECK ((cep ~ '^[0-9]{8}$'::text)),
    CONSTRAINT shipping_rates_shipping_value_check CHECK ((shipping_value >= (0)::numeric)),
    CONSTRAINT shipping_rates_uf_check CHECK (((uf)::text = upper((uf)::text)))
);


--
-- Name: shipping_rates_id_seq; Type: SEQUENCE; Schema: orders; Owner: -
--

ALTER TABLE orders.shipping_rates ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME orders.shipping_rates_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: v_paid_sales; Type: VIEW; Schema: orders; Owner: -
--

CREATE VIEW orders.v_paid_sales AS
 SELECT so.id AS sale_order_id,
    so.client_id,
    COALESCE(p.paid_at, so.created_at) AS sold_at,
    (COALESCE(p.paid_at, so.created_at))::date AS sale_date,
    so.total_amount,
    so.subtotal,
    so.shipping_value,
    so.payment_fee_value,
    p.payment_type,
    p.insurance_value
   FROM (orders.sale_orders so
     JOIN orders.abacatepay_payments p ON ((p.sale_order_id = so.id)))
  WHERE ((p.payment_status = 'paid'::text) AND (p.processed_at IS NOT NULL) AND (so.status <> 'cancelled'::text));


--
-- Name: auth_events; Type: TABLE; Schema: sessions_hub; Owner: -
--

CREATE TABLE sessions_hub.auth_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    session_id uuid,
    event_type text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    ip_address inet,
    user_agent text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT auth_events_event_type_check CHECK ((event_type = ANY (ARRAY['login'::text, 'logout'::text, 'logout_all'::text, 'session_revoked'::text])))
);


--
-- Name: sessions; Type: TABLE; Schema: sessions_hub; Owner: -
--

CREATE TABLE sessions_hub.sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    access_token_hash text NOT NULL,
    refresh_token_hash text NOT NULL,
    is_revoked boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    ip_address inet,
    user_agent text
);


--
-- Name: abacatepay_products abacatepay_products_abacate_external_id_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_products
    ADD CONSTRAINT abacatepay_products_abacate_external_id_key UNIQUE (abacate_external_id);


--
-- Name: abacatepay_products abacatepay_products_abacate_product_id_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_products
    ADD CONSTRAINT abacatepay_products_abacate_product_id_key UNIQUE (abacate_product_id);


--
-- Name: abacatepay_products abacatepay_products_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_products
    ADD CONSTRAINT abacatepay_products_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_shipping_products abacatepay_shipping_products_abacate_external_id_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_shipping_products
    ADD CONSTRAINT abacatepay_shipping_products_abacate_external_id_key UNIQUE (abacate_external_id);


--
-- Name: abacatepay_shipping_products abacatepay_shipping_products_abacate_product_id_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_shipping_products
    ADD CONSTRAINT abacatepay_shipping_products_abacate_product_id_key UNIQUE (abacate_product_id);


--
-- Name: abacatepay_shipping_products abacatepay_shipping_products_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_shipping_products
    ADD CONSTRAINT abacatepay_shipping_products_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_shipping_products abacatepay_shipping_products_price_cents_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_shipping_products
    ADD CONSTRAINT abacatepay_shipping_products_price_cents_key UNIQUE (price_cents);


--
-- Name: brands brands_name_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.brands
    ADD CONSTRAINT brands_name_key UNIQUE (name);


--
-- Name: brands brands_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.brands
    ADD CONSTRAINT brands_pkey PRIMARY KEY (id);


--
-- Name: meta_catalog_products meta_catalog_products_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.meta_catalog_products
    ADD CONSTRAINT meta_catalog_products_pkey PRIMARY KEY (product_id);


--
-- Name: product_embedding product_embedding_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.product_embedding
    ADD CONSTRAINT product_embedding_pkey PRIMARY KEY (product_id);


--
-- Name: product_groups product_groups_name_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.product_groups
    ADD CONSTRAINT product_groups_name_key UNIQUE (name);


--
-- Name: product_groups product_groups_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.product_groups
    ADD CONSTRAINT product_groups_pkey PRIMARY KEY (id);


--
-- Name: product_replenishment product_replenishment_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.product_replenishment
    ADD CONSTRAINT product_replenishment_pkey PRIMARY KEY (product_id);


--
-- Name: products products_barcode_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.products
    ADD CONSTRAINT products_barcode_key UNIQUE (barcode);


--
-- Name: products products_code_key; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.products
    ADD CONSTRAINT products_code_key UNIQUE (code);


--
-- Name: products products_pkey; Type: CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.products
    ADD CONSTRAINT products_pkey PRIMARY KEY (id);


--
-- Name: athlete_attribution_errors athlete_attribution_errors_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_attribution_errors
    ADD CONSTRAINT athlete_attribution_errors_pkey PRIMARY KEY (id);


--
-- Name: athlete_leads athlete_leads_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_leads
    ADD CONSTRAINT athlete_leads_pkey PRIMARY KEY (id);


--
-- Name: athlete_sale_attributions athlete_sale_attributions_phone_unique; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_phone_unique UNIQUE (phone);


--
-- Name: athlete_sale_attributions athlete_sale_attributions_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_pkey PRIMARY KEY (id);


--
-- Name: athlete_sale_attributions athlete_sale_attributions_sale_unique; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_sale_unique UNIQUE (sale_order_id);


--
-- Name: athletes athletes_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athletes
    ADD CONSTRAINT athletes_pkey PRIMARY KEY (id);


--
-- Name: clients clients_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.clients
    ADD CONSTRAINT clients_pkey PRIMARY KEY (id);


--
-- Name: contact_types contact_types_name_key; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.contact_types
    ADD CONSTRAINT contact_types_name_key UNIQUE (name);


--
-- Name: contact_types contact_types_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.contact_types
    ADD CONSTRAINT contact_types_pkey PRIMARY KEY (id);


--
-- Name: partner_agreements partner_agreements_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_agreements
    ADD CONSTRAINT partner_agreements_pkey PRIMARY KEY (id);


--
-- Name: partner_payment_items partner_payment_items_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payment_items
    ADD CONSTRAINT partner_payment_items_pkey PRIMARY KEY (id);


--
-- Name: partner_payments partner_payments_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payments
    ADD CONSTRAINT partner_payments_pkey PRIMARY KEY (id);


--
-- Name: sellers sellers_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.sellers
    ADD CONSTRAINT sellers_pkey PRIMARY KEY (id);


--
-- Name: sellers sellers_user_id_unique; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.sellers
    ADD CONSTRAINT sellers_user_id_unique UNIQUE (user_id);


--
-- Name: suppliers suppliers_pkey; Type: CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.suppliers
    ADD CONSTRAINT suppliers_pkey PRIMARY KEY (id);


--
-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: finance; Owner: -
--

ALTER TABLE ONLY finance.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);


--
-- Name: transactions transactions_pkey; Type: CONSTRAINT; Schema: finance; Owner: -
--

ALTER TABLE ONLY finance.transactions
    ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);


--
-- Name: movement_types movement_types_code_key; Type: CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.movement_types
    ADD CONSTRAINT movement_types_code_key UNIQUE (code);


--
-- Name: movement_types movement_types_pkey; Type: CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.movement_types
    ADD CONSTRAINT movement_types_pkey PRIMARY KEY (id);


--
-- Name: stock_balances stock_balances_pkey; Type: CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_balances
    ADD CONSTRAINT stock_balances_pkey PRIMARY KEY (product_id);


--
-- Name: stock_balances stock_balances_product_id_key; Type: CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_balances
    ADD CONSTRAINT stock_balances_product_id_key UNIQUE (product_id);


--
-- Name: stock_movements stock_movements_pkey; Type: CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_movements
    ADD CONSTRAINT stock_movements_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_order_products abacatepay_order_products_abacate_external_id_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_order_products
    ADD CONSTRAINT abacatepay_order_products_abacate_external_id_key UNIQUE (abacate_external_id);


--
-- Name: abacatepay_order_products abacatepay_order_products_abacate_product_id_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_order_products
    ADD CONSTRAINT abacatepay_order_products_abacate_product_id_key UNIQUE (abacate_product_id);


--
-- Name: abacatepay_order_products abacatepay_order_products_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_order_products
    ADD CONSTRAINT abacatepay_order_products_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_order_products abacatepay_order_products_public_code_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_order_products
    ADD CONSTRAINT abacatepay_order_products_public_code_key UNIQUE (public_code);


--
-- Name: abacatepay_order_products abacatepay_order_products_sale_order_id_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_order_products
    ADD CONSTRAINT abacatepay_order_products_sale_order_id_key UNIQUE (sale_order_id);


--
-- Name: abacatepay_payments abacatepay_payments_abacate_payment_id_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_payments
    ADD CONSTRAINT abacatepay_payments_abacate_payment_id_key UNIQUE (abacate_payment_id);


--
-- Name: abacatepay_payments abacatepay_payments_external_id_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_payments
    ADD CONSTRAINT abacatepay_payments_external_id_key UNIQUE (external_id);


--
-- Name: abacatepay_payments abacatepay_payments_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_payments
    ADD CONSTRAINT abacatepay_payments_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_webhook_events abacatepay_webhook_events_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_webhook_events
    ADD CONSTRAINT abacatepay_webhook_events_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_webhook_events abacatepay_webhook_events_webhook_event_id_key; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_webhook_events
    ADD CONSTRAINT abacatepay_webhook_events_webhook_event_id_key UNIQUE (webhook_event_id);


--
-- Name: client_product_replenishment client_product_replenishment_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.client_product_replenishment
    ADD CONSTRAINT client_product_replenishment_pkey PRIMARY KEY (id);


--
-- Name: client_product_replenishment client_product_replenishment_unique; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.client_product_replenishment
    ADD CONSTRAINT client_product_replenishment_unique UNIQUE (client_id, product_id);


--
-- Name: monthly_goals monthly_goals_goal_month_unique; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.monthly_goals
    ADD CONSTRAINT monthly_goals_goal_month_unique UNIQUE (goal_month);


--
-- Name: monthly_goals monthly_goals_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.monthly_goals
    ADD CONSTRAINT monthly_goals_pkey PRIMARY KEY (id);


--
-- Name: purchase_order_items purchase_order_items_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.purchase_order_items
    ADD CONSTRAINT purchase_order_items_pkey PRIMARY KEY (id);


--
-- Name: purchase_orders purchase_orders_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.purchase_orders
    ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);


--
-- Name: sale_order_items sale_order_items_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_order_items
    ADD CONSTRAINT sale_order_items_pkey PRIMARY KEY (id);


--
-- Name: sale_order_tracking sale_order_tracking_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_order_tracking
    ADD CONSTRAINT sale_order_tracking_pkey PRIMARY KEY (id);


--
-- Name: sale_orders sale_orders_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_orders
    ADD CONSTRAINT sale_orders_pkey PRIMARY KEY (id);


--
-- Name: shipping_rates shipping_rates_pkey; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.shipping_rates
    ADD CONSTRAINT shipping_rates_pkey PRIMARY KEY (id);


--
-- Name: shipping_rates shipping_rates_unique; Type: CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.shipping_rates
    ADD CONSTRAINT shipping_rates_unique UNIQUE (uf, city, cep, carrier_name);


--
-- Name: auth_events auth_events_pkey; Type: CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.auth_events
    ADD CONSTRAINT auth_events_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_access_token_hash_key; Type: CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.sessions
    ADD CONSTRAINT sessions_access_token_hash_key UNIQUE (access_token_hash);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_refresh_token_hash_key; Type: CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.sessions
    ADD CONSTRAINT sessions_refresh_token_hash_key UNIQUE (refresh_token_hash);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: abacatepay_products_current_idx; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX abacatepay_products_current_idx ON catalog.abacatepay_products USING btree (product_id, is_current);


--
-- Name: abacatepay_products_one_current_per_product; Type: INDEX; Schema: catalog; Owner: -
--

CREATE UNIQUE INDEX abacatepay_products_one_current_per_product ON catalog.abacatepay_products USING btree (product_id) WHERE (is_current = true);


--
-- Name: abacatepay_products_price_idx; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX abacatepay_products_price_idx ON catalog.abacatepay_products USING btree (product_id, price_cents);


--
-- Name: abacatepay_products_product_id_idx; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX abacatepay_products_product_id_idx ON catalog.abacatepay_products USING btree (product_id);


--
-- Name: idx_brands_is_active; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_brands_is_active ON catalog.brands USING btree (is_active);


--
-- Name: idx_brands_is_deleted; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_brands_is_deleted ON catalog.brands USING btree (is_deleted);


--
-- Name: idx_product_groups_is_active; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_product_groups_is_active ON catalog.product_groups USING btree (is_active);


--
-- Name: idx_product_groups_is_deleted; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_product_groups_is_deleted ON catalog.product_groups USING btree (is_deleted);


--
-- Name: idx_products_brand_id; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_products_brand_id ON catalog.products USING btree (brand_id);


--
-- Name: idx_products_display_order; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_products_display_order ON catalog.products USING btree (display_order);


--
-- Name: idx_products_group_id; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_products_group_id ON catalog.products USING btree (group_id);


--
-- Name: idx_products_is_active; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_products_is_active ON catalog.products USING btree (is_active);


--
-- Name: idx_products_is_deleted; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_products_is_deleted ON catalog.products USING btree (is_deleted);


--
-- Name: idx_products_supplier_id; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX idx_products_supplier_id ON catalog.products USING btree (supplier_id);


--
-- Name: products_name_trgm_idx; Type: INDEX; Schema: catalog; Owner: -
--

CREATE INDEX products_name_trgm_idx ON catalog.products USING gin (name public.gin_trgm_ops);


--
-- Name: athlete_leads_one_active_phone; Type: INDEX; Schema: contacts; Owner: -
--

CREATE UNIQUE INDEX athlete_leads_one_active_phone ON contacts.athlete_leads USING btree (phone) WHERE (is_active = true);


--
-- Name: athlete_leads_one_active_phone_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE UNIQUE INDEX athlete_leads_one_active_phone_idx ON contacts.athlete_leads USING btree (phone) WHERE (is_active = true);


--
-- Name: athlete_sale_attributions_athlete_sold_at_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE INDEX athlete_sale_attributions_athlete_sold_at_idx ON contacts.athlete_sale_attributions USING btree (athlete_id, sold_at DESC);


--
-- Name: partner_payment_items_payment_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE INDEX partner_payment_items_payment_idx ON contacts.partner_payment_items USING btree (partner_payment_id);


--
-- Name: partner_payment_items_product_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE INDEX partner_payment_items_product_idx ON contacts.partner_payment_items USING btree (product_id);


--
-- Name: partner_payments_agreement_id_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE INDEX partner_payments_agreement_id_idx ON contacts.partner_payments USING btree (agreement_id);


--
-- Name: partner_payments_agreement_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE INDEX partner_payments_agreement_idx ON contacts.partner_payments USING btree (agreement_id);


--
-- Name: partner_payments_partner_idx; Type: INDEX; Schema: contacts; Owner: -
--

CREATE INDEX partner_payments_partner_idx ON contacts.partner_payments USING btree (partner_id);


--
-- Name: finance_transactions_account_idx; Type: INDEX; Schema: finance; Owner: -
--

CREATE INDEX finance_transactions_account_idx ON finance.transactions USING btree (account_id, occurred_at DESC);


--
-- Name: finance_transactions_partner_payment_unique_idx; Type: INDEX; Schema: finance; Owner: -
--

CREATE UNIQUE INDEX finance_transactions_partner_payment_unique_idx ON finance.transactions USING btree (reference_type, reference_id) WHERE (reference_type = 'partner_payment'::text);


--
-- Name: finance_transactions_reference_idx; Type: INDEX; Schema: finance; Owner: -
--

CREATE INDEX finance_transactions_reference_idx ON finance.transactions USING btree (reference_type, reference_id);


--
-- Name: idx_stock_balances_product_id; Type: INDEX; Schema: inventory; Owner: -
--

CREATE INDEX idx_stock_balances_product_id ON inventory.stock_balances USING btree (product_id);


--
-- Name: idx_stock_movements_product_id; Type: INDEX; Schema: inventory; Owner: -
--

CREATE INDEX idx_stock_movements_product_id ON inventory.stock_movements USING btree (product_id);


--
-- Name: idx_stock_movements_user_id; Type: INDEX; Schema: inventory; Owner: -
--

CREATE INDEX idx_stock_movements_user_id ON inventory.stock_movements USING btree (user_id);


--
-- Name: stock_movements_reference_idx; Type: INDEX; Schema: inventory; Owner: -
--

CREATE INDEX stock_movements_reference_idx ON inventory.stock_movements USING btree (reference_type, reference_id);


--
-- Name: idx_abacatepay_webhook_events_event_type; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_abacatepay_webhook_events_event_type ON orders.abacatepay_webhook_events USING btree (event_type);


--
-- Name: idx_abacatepay_webhook_events_payment_id; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_abacatepay_webhook_events_payment_id ON orders.abacatepay_webhook_events USING btree (payment_id);


--
-- Name: idx_cpr_client; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_cpr_client ON orders.client_product_replenishment USING btree (client_id);


--
-- Name: idx_cpr_product; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_cpr_product ON orders.client_product_replenishment USING btree (product_id);


--
-- Name: idx_cpr_remind_due; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_cpr_remind_due ON orders.client_product_replenishment USING btree (remind_on) WHERE (reminder_status = 'pending'::text);


--
-- Name: idx_shipping_rates_carrier; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_shipping_rates_carrier ON orders.shipping_rates USING btree (carrier_name);


--
-- Name: idx_shipping_rates_cep; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_shipping_rates_cep ON orders.shipping_rates USING btree (cep);


--
-- Name: idx_shipping_rates_uf_city; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX idx_shipping_rates_uf_city ON orders.shipping_rates USING btree (uf, city);


--
-- Name: sale_order_items_sale_order_id_idx; Type: INDEX; Schema: orders; Owner: -
--

CREATE INDEX sale_order_items_sale_order_id_idx ON orders.sale_order_items USING btree (sale_order_id);


--
-- Name: idx_sessions_hub_auth_events_created_at; Type: INDEX; Schema: sessions_hub; Owner: -
--

CREATE INDEX idx_sessions_hub_auth_events_created_at ON sessions_hub.auth_events USING btree (created_at);


--
-- Name: idx_sessions_hub_auth_events_session_id; Type: INDEX; Schema: sessions_hub; Owner: -
--

CREATE INDEX idx_sessions_hub_auth_events_session_id ON sessions_hub.auth_events USING btree (session_id);


--
-- Name: idx_sessions_hub_auth_events_user_id; Type: INDEX; Schema: sessions_hub; Owner: -
--

CREATE INDEX idx_sessions_hub_auth_events_user_id ON sessions_hub.auth_events USING btree (user_id);


--
-- Name: idx_sessions_hub_sessions_expires_at; Type: INDEX; Schema: sessions_hub; Owner: -
--

CREATE INDEX idx_sessions_hub_sessions_expires_at ON sessions_hub.sessions USING btree (expires_at);


--
-- Name: idx_sessions_hub_sessions_user_id; Type: INDEX; Schema: sessions_hub; Owner: -
--

CREATE INDEX idx_sessions_hub_sessions_user_id ON sessions_hub.sessions USING btree (user_id);


--
-- Name: brands refresh_meta_catalog_after_brand_change; Type: TRIGGER; Schema: catalog; Owner: -
--

CREATE TRIGGER refresh_meta_catalog_after_brand_change AFTER UPDATE ON catalog.brands FOR EACH ROW EXECUTE FUNCTION catalog.trg_refresh_meta_catalog_brand();


--
-- Name: products refresh_meta_catalog_after_product_change; Type: TRIGGER; Schema: catalog; Owner: -
--

CREATE TRIGGER refresh_meta_catalog_after_product_change AFTER INSERT OR UPDATE ON catalog.products FOR EACH ROW EXECUTE FUNCTION catalog.trg_refresh_meta_catalog_product();


--
-- Name: abacatepay_products trg_abacatepay_products_updated_at; Type: TRIGGER; Schema: catalog; Owner: -
--

CREATE TRIGGER trg_abacatepay_products_updated_at BEFORE UPDATE ON catalog.abacatepay_products FOR EACH ROW EXECUTE FUNCTION catalog.set_abacatepay_products_updated_at();


--
-- Name: stock_balances refresh_meta_catalog_after_stock_change; Type: TRIGGER; Schema: inventory; Owner: -
--

CREATE TRIGGER refresh_meta_catalog_after_stock_change AFTER INSERT OR UPDATE ON inventory.stock_balances FOR EACH ROW EXECUTE FUNCTION inventory.trg_refresh_meta_catalog_stock();


--
-- Name: abacatepay_payments trg_process_athlete_acquisition; Type: TRIGGER; Schema: orders; Owner: -
--

CREATE TRIGGER trg_process_athlete_acquisition AFTER INSERT OR UPDATE OF payment_status, processed_at ON orders.abacatepay_payments FOR EACH ROW EXECUTE FUNCTION orders.trigger_process_athlete_acquisition();

ALTER TABLE orders.abacatepay_payments DISABLE TRIGGER trg_process_athlete_acquisition;


--
-- Name: abacatepay_products abacatepay_products_product_id_fkey; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.abacatepay_products
    ADD CONSTRAINT abacatepay_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id);


--
-- Name: products fk_products_brand; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.products
    ADD CONSTRAINT fk_products_brand FOREIGN KEY (brand_id) REFERENCES catalog.brands(id) ON DELETE SET NULL;


--
-- Name: products fk_products_group; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.products
    ADD CONSTRAINT fk_products_group FOREIGN KEY (group_id) REFERENCES catalog.product_groups(id) ON DELETE SET NULL;


--
-- Name: products fk_products_supplier; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.products
    ADD CONSTRAINT fk_products_supplier FOREIGN KEY (supplier_id) REFERENCES contacts.suppliers(id) ON DELETE SET NULL;


--
-- Name: meta_catalog_products meta_catalog_products_product_id_fkey; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.meta_catalog_products
    ADD CONSTRAINT meta_catalog_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id);


--
-- Name: product_embedding product_embedding_product_id_fkey; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.product_embedding
    ADD CONSTRAINT product_embedding_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE CASCADE;


--
-- Name: product_replenishment product_replenishment_product_id_fkey; Type: FK CONSTRAINT; Schema: catalog; Owner: -
--

ALTER TABLE ONLY catalog.product_replenishment
    ADD CONSTRAINT product_replenishment_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE CASCADE;


--
-- Name: athlete_leads athlete_leads_athlete_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_leads
    ADD CONSTRAINT athlete_leads_athlete_id_fkey FOREIGN KEY (athlete_id) REFERENCES contacts.athletes(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: athlete_sale_attributions athlete_sale_attributions_athlete_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_athlete_fkey FOREIGN KEY (athlete_id) REFERENCES contacts.athletes(id);


--
-- Name: athlete_sale_attributions athlete_sale_attributions_client_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_client_fkey FOREIGN KEY (client_id) REFERENCES contacts.clients(id);


--
-- Name: athlete_sale_attributions athlete_sale_attributions_lead_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_lead_fkey FOREIGN KEY (athlete_lead_id) REFERENCES contacts.athlete_leads(id);


--
-- Name: athlete_sale_attributions athlete_sale_attributions_sale_order_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.athlete_sale_attributions
    ADD CONSTRAINT athlete_sale_attributions_sale_order_fkey FOREIGN KEY (sale_order_id) REFERENCES orders.sale_orders(id);


--
-- Name: clients clients_contact_type_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.clients
    ADD CONSTRAINT clients_contact_type_id_fkey FOREIGN KEY (contact_type_id) REFERENCES contacts.contact_types(id);


--
-- Name: clients clients_seller_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.clients
    ADD CONSTRAINT clients_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES contacts.sellers(id);


--
-- Name: partner_agreements partner_agreements_partner_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_agreements
    ADD CONSTRAINT partner_agreements_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES contacts.athletes(id);


--
-- Name: partner_payment_items partner_payment_items_partner_payment_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payment_items
    ADD CONSTRAINT partner_payment_items_partner_payment_id_fkey FOREIGN KEY (partner_payment_id) REFERENCES contacts.partner_payments(id) ON DELETE RESTRICT;


--
-- Name: partner_payment_items partner_payment_items_product_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payment_items
    ADD CONSTRAINT partner_payment_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: partner_payments partner_payments_agreement_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payments
    ADD CONSTRAINT partner_payments_agreement_id_fkey FOREIGN KEY (agreement_id) REFERENCES contacts.partner_agreements(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: partner_payments partner_payments_cash_account_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payments
    ADD CONSTRAINT partner_payments_cash_account_id_fkey FOREIGN KEY (cash_account_id) REFERENCES finance.accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: partner_payments partner_payments_financial_transaction_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payments
    ADD CONSTRAINT partner_payments_financial_transaction_id_fkey FOREIGN KEY (financial_transaction_id) REFERENCES finance.transactions(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: partner_payments partner_payments_partner_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.partner_payments
    ADD CONSTRAINT partner_payments_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES contacts.athletes(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: sellers sellers_user_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.sellers
    ADD CONSTRAINT sellers_user_id_fkey FOREIGN KEY (user_id) REFERENCES sessions_hub.users(id) ON DELETE SET NULL;


--
-- Name: suppliers suppliers_contact_type_id_fkey; Type: FK CONSTRAINT; Schema: contacts; Owner: -
--

ALTER TABLE ONLY contacts.suppliers
    ADD CONSTRAINT suppliers_contact_type_id_fkey FOREIGN KEY (contact_type_id) REFERENCES contacts.contact_types(id);


--
-- Name: transactions transactions_account_id_fkey; Type: FK CONSTRAINT; Schema: finance; Owner: -
--

ALTER TABLE ONLY finance.transactions
    ADD CONSTRAINT transactions_account_id_fkey FOREIGN KEY (account_id) REFERENCES finance.accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT;


--
-- Name: transactions transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: finance; Owner: -
--

ALTER TABLE ONLY finance.transactions
    ADD CONSTRAINT transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES sessions_hub.users(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: stock_movements fk_movement_type; Type: FK CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_movements
    ADD CONSTRAINT fk_movement_type FOREIGN KEY (movement_type_id) REFERENCES inventory.movement_types(id);


--
-- Name: stock_balances stock_balances_product_id_fkey; Type: FK CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_balances
    ADD CONSTRAINT stock_balances_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE CASCADE;


--
-- Name: stock_movements stock_movements_product_id_fkey; Type: FK CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_movements
    ADD CONSTRAINT stock_movements_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE RESTRICT;


--
-- Name: stock_movements stock_movements_user_id_fkey; Type: FK CONSTRAINT; Schema: inventory; Owner: -
--

ALTER TABLE ONLY inventory.stock_movements
    ADD CONSTRAINT stock_movements_user_id_fkey FOREIGN KEY (user_id) REFERENCES sessions_hub.users(id) ON DELETE SET NULL;


--
-- Name: abacatepay_order_products abacatepay_order_products_sale_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_order_products
    ADD CONSTRAINT abacatepay_order_products_sale_order_id_fkey FOREIGN KEY (sale_order_id) REFERENCES orders.sale_orders(id);


--
-- Name: abacatepay_payments abacatepay_payments_sale_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_payments
    ADD CONSTRAINT abacatepay_payments_sale_order_id_fkey FOREIGN KEY (sale_order_id) REFERENCES orders.sale_orders(id);


--
-- Name: abacatepay_webhook_events abacatepay_webhook_events_payment_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_webhook_events
    ADD CONSTRAINT abacatepay_webhook_events_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES orders.abacatepay_payments(id);


--
-- Name: abacatepay_webhook_events abacatepay_webhook_events_sale_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.abacatepay_webhook_events
    ADD CONSTRAINT abacatepay_webhook_events_sale_order_id_fkey FOREIGN KEY (sale_order_id) REFERENCES orders.sale_orders(id);


--
-- Name: client_product_replenishment client_product_replenishment_client_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.client_product_replenishment
    ADD CONSTRAINT client_product_replenishment_client_id_fkey FOREIGN KEY (client_id) REFERENCES contacts.clients(id) ON DELETE CASCADE;


--
-- Name: client_product_replenishment client_product_replenishment_last_sale_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.client_product_replenishment
    ADD CONSTRAINT client_product_replenishment_last_sale_order_id_fkey FOREIGN KEY (last_sale_order_id) REFERENCES orders.sale_orders(id) ON DELETE SET NULL;


--
-- Name: client_product_replenishment client_product_replenishment_product_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.client_product_replenishment
    ADD CONSTRAINT client_product_replenishment_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE CASCADE;


--
-- Name: purchase_order_items purchase_order_items_product_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.purchase_order_items
    ADD CONSTRAINT purchase_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE RESTRICT;


--
-- Name: purchase_order_items purchase_order_items_purchase_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.purchase_order_items
    ADD CONSTRAINT purchase_order_items_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES orders.purchase_orders(id) ON DELETE CASCADE;


--
-- Name: purchase_orders purchase_orders_supplier_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.purchase_orders
    ADD CONSTRAINT purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES contacts.suppliers(id) ON DELETE RESTRICT;


--
-- Name: sale_order_items sale_order_items_product_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_order_items
    ADD CONSTRAINT sale_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES catalog.products(id) ON DELETE RESTRICT;


--
-- Name: sale_order_items sale_order_items_sale_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_order_items
    ADD CONSTRAINT sale_order_items_sale_order_id_fkey FOREIGN KEY (sale_order_id) REFERENCES orders.sale_orders(id) ON DELETE CASCADE;


--
-- Name: sale_order_items sale_order_items_seller_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_order_items
    ADD CONSTRAINT sale_order_items_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES contacts.sellers(id) ON DELETE SET NULL;


--
-- Name: sale_order_tracking sale_order_tracking_sale_order_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_order_tracking
    ADD CONSTRAINT sale_order_tracking_sale_order_id_fkey FOREIGN KEY (sale_order_id) REFERENCES orders.sale_orders(id) ON DELETE CASCADE;


--
-- Name: sale_orders sale_orders_client_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_orders
    ADD CONSTRAINT sale_orders_client_id_fkey FOREIGN KEY (client_id) REFERENCES contacts.clients(id) ON DELETE RESTRICT;


--
-- Name: sale_orders sale_orders_seller_id_fkey; Type: FK CONSTRAINT; Schema: orders; Owner: -
--

ALTER TABLE ONLY orders.sale_orders
    ADD CONSTRAINT sale_orders_seller_id_fkey FOREIGN KEY (seller_id) REFERENCES contacts.sellers(id) ON DELETE SET NULL;


--
-- Name: auth_events auth_events_session_id_fkey; Type: FK CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.auth_events
    ADD CONSTRAINT auth_events_session_id_fkey FOREIGN KEY (session_id) REFERENCES sessions_hub.sessions(id) ON DELETE SET NULL;


--
-- Name: auth_events auth_events_user_id_fkey; Type: FK CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.auth_events
    ADD CONSTRAINT auth_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES sessions_hub.users(id) ON DELETE SET NULL;


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: sessions_hub; Owner: -
--

ALTER TABLE ONLY sessions_hub.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES sessions_hub.users(id) ON DELETE CASCADE;


--
-- Name: abacatepay_products; Type: ROW SECURITY; Schema: catalog; Owner: -
--

ALTER TABLE catalog.abacatepay_products ENABLE ROW LEVEL SECURITY;

--
-- Name: abacatepay_shipping_products; Type: ROW SECURITY; Schema: catalog; Owner: -
--

ALTER TABLE catalog.abacatepay_shipping_products ENABLE ROW LEVEL SECURITY;

--
-- Name: meta_catalog_products; Type: ROW SECURITY; Schema: catalog; Owner: -
--

ALTER TABLE catalog.meta_catalog_products ENABLE ROW LEVEL SECURITY;

--
-- Name: product_embedding; Type: ROW SECURITY; Schema: catalog; Owner: -
--

ALTER TABLE catalog.product_embedding ENABLE ROW LEVEL SECURITY;

--
-- Name: product_replenishment; Type: ROW SECURITY; Schema: catalog; Owner: -
--

ALTER TABLE catalog.product_replenishment ENABLE ROW LEVEL SECURITY;

--
-- Name: product_replenishment service_role_all; Type: POLICY; Schema: catalog; Owner: -
--

CREATE POLICY service_role_all ON catalog.product_replenishment TO service_role USING (true) WITH CHECK (true);


--
-- Name: athlete_attribution_errors; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athlete_attribution_errors ENABLE ROW LEVEL SECURITY;

--
-- Name: athlete_leads; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athlete_leads ENABLE ROW LEVEL SECURITY;

--
-- Name: athlete_sale_attributions; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athlete_sale_attributions ENABLE ROW LEVEL SECURITY;

--
-- Name: athletes; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.athletes ENABLE ROW LEVEL SECURITY;

--
-- Name: partner_agreements; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.partner_agreements ENABLE ROW LEVEL SECURITY;

--
-- Name: partner_payment_items; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.partner_payment_items ENABLE ROW LEVEL SECURITY;

--
-- Name: partner_payments; Type: ROW SECURITY; Schema: contacts; Owner: -
--

ALTER TABLE contacts.partner_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: accounts; Type: ROW SECURITY; Schema: finance; Owner: -
--

ALTER TABLE finance.accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: transactions; Type: ROW SECURITY; Schema: finance; Owner: -
--

ALTER TABLE finance.transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: stock_movements; Type: ROW SECURITY; Schema: inventory; Owner: -
--

ALTER TABLE inventory.stock_movements ENABLE ROW LEVEL SECURITY;

--
-- Name: abacatepay_order_products; Type: ROW SECURITY; Schema: orders; Owner: -
--

ALTER TABLE orders.abacatepay_order_products ENABLE ROW LEVEL SECURITY;

--
-- Name: abacatepay_payments; Type: ROW SECURITY; Schema: orders; Owner: -
--

ALTER TABLE orders.abacatepay_payments ENABLE ROW LEVEL SECURITY;

--
-- Name: abacatepay_webhook_events; Type: ROW SECURITY; Schema: orders; Owner: -
--

ALTER TABLE orders.abacatepay_webhook_events ENABLE ROW LEVEL SECURITY;

--
-- Name: client_product_replenishment; Type: ROW SECURITY; Schema: orders; Owner: -
--

ALTER TABLE orders.client_product_replenishment ENABLE ROW LEVEL SECURITY;

--
-- Name: monthly_goals; Type: ROW SECURITY; Schema: orders; Owner: -
--

ALTER TABLE orders.monthly_goals ENABLE ROW LEVEL SECURITY;

--
-- Name: client_product_replenishment service_role_all; Type: POLICY; Schema: orders; Owner: -
--

CREATE POLICY service_role_all ON orders.client_product_replenishment TO service_role USING (true) WITH CHECK (true);


--
-- Name: shipping_rates; Type: ROW SECURITY; Schema: orders; Owner: -
--

ALTER TABLE orders.shipping_rates ENABLE ROW LEVEL SECURITY;

--
-- Name: supabase_realtime; Type: PUBLICATION; Schema: -; Owner: -
--



--
-- Name: issue_graphql_placeholder; Type: EVENT TRIGGER; Schema: -; Owner: -
--



--
-- Name: issue_pg_cron_access; Type: EVENT TRIGGER; Schema: -; Owner: -
--



--
-- Name: issue_pg_graphql_access; Type: EVENT TRIGGER; Schema: -; Owner: -
--



--
-- Name: issue_pg_net_access; Type: EVENT TRIGGER; Schema: -; Owner: -
--



--
-- Name: pgrst_ddl_watch; Type: EVENT TRIGGER; Schema: -; Owner: -
--



--
-- Name: pgrst_drop_watch; Type: EVENT TRIGGER; Schema: -; Owner: -
--



--
-- PostgreSQL database dump complete
--

\unrestrict 7gf99Slz3h3FUpOBDu46eWHIPTZ81mQJvwRhxvB8Q2ZfWXCkD11myxBT09FoJ7A

