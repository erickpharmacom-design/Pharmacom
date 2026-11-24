-- Segmentação Ouro/Prata/Bronze, histórico, consentimento de WhatsApp e campanhas por público.
--
-- Regra v1 (por cliente, sobre todos os pedidos pagos até a data de referência):
--   faturamento = soma do total dos pedidos pagos (orders.v_paid_sales: sem cancelados nem estornados);
--   pedidos     = pedidos pagos distintos;
--   percentil   = PERCENT_RANK ascendente de cada um sobre toda a base com compra;
--   score       = 0,5 × percentil do faturamento + 0,5 × percentil dos pedidos;
--   posição     = score desc, faturamento desc, pedidos desc, cliente asc;
--   Ouro até CEIL(N/3), Prata até CEIL(2N/3), o resto Bronze (tercis por posição, nunca por corte de score).
-- Cliente sem pedido pago fica fora dos tercis ("Sem compra" nas telas).
--
-- Cada cálculo grava um snapshot por cliente (cliente, data, versão da regra): reprocessar a mesma data
-- substitui o snapshot daquela data, sem duplicar, e o log de execuções guarda cada rodada.

create schema if not exists crm;

-- ── Snapshots ─────────────────────────────────────────────────────────────────

create table if not exists crm.segment_runs (
  id bigint generated always as identity primary key,
  reference_date date not null,
  rule_version text not null,
  trigger text not null check (trigger in ('schedule', 'manual')),
  triggered_by uuid,
  clients integer not null,
  gold integer not null,
  silver integer not null,
  bronze integer not null,
  without_purchase integer not null,
  replaced integer not null,
  duration_ms integer not null,
  created_at timestamptz not null default now()
);

create index if not exists crm_segment_runs_date_idx on crm.segment_runs (reference_date desc, rule_version);

create table if not exists crm.client_segments (
  client_id bigint not null references contacts.clients (id),
  reference_date date not null,
  rule_version text not null,
  run_id bigint not null references crm.segment_runs (id),
  segment text not null check (segment in ('gold', 'silver', 'bronze')),
  previous_segment text check (previous_segment in ('gold', 'silver', 'bronze')),
  movement text not null check (movement in ('new', 'up', 'down', 'kept')),
  revenue numeric(14, 2) not null,
  orders integer not null,
  profit numeric(14, 2) not null,
  units numeric(14, 3) not null,
  distinct_products integer not null,
  first_purchase date not null,
  last_purchase date not null,
  percentile_value numeric(8, 6) not null,
  percentile_frequency numeric(8, 6) not null,
  score numeric(8, 6) not null,
  position integer not null,
  base_size integer not null,
  computed_at timestamptz not null default now(),
  primary key (client_id, reference_date, rule_version)
);

create index if not exists crm_client_segments_date_idx on crm.client_segments (rule_version, reference_date, segment);

-- Classificação atual: o snapshot mais recente da regra vigente.
create or replace view crm.v_client_current_segment as
select cs.*
  from crm.client_segments cs
 where cs.rule_version = 'v1'
   and cs.reference_date = (select max(reference_date) from crm.client_segments where rule_version = 'v1');

create or replace function crm.compute_client_segments(
  p_reference_date date,
  p_rule_version text default 'v1',
  p_trigger text default 'manual',
  p_user uuid default null
) returns jsonb
language plpgsql
set search_path to 'crm', 'orders', 'contacts', 'catalog', 'public'
as $$
declare
  v_started timestamptz := clock_timestamp();
  v_run_id bigint;
  v_replaced integer;
  v_counts record;
  v_without integer;
begin
  if p_rule_version <> 'v1' then
    raise exception 'Versão de regra desconhecida: %', p_rule_version;
  end if;
  if p_reference_date is null then
    raise exception 'Data de referência é obrigatória';
  end if;

  -- Uma execução por vez: rotina diária e reprocessamento manual não se cruzam.
  perform pg_advisory_xact_lock(hashtextextended('crm.compute_client_segments', 0));

  insert into crm.segment_runs (reference_date, rule_version, trigger, triggered_by, clients, gold, silver, bronze, without_purchase, replaced, duration_ms)
  values (p_reference_date, p_rule_version, p_trigger, p_user, 0, 0, 0, 0, 0, 0, 0)
  returning id into v_run_id;

  delete from crm.client_segments where reference_date = p_reference_date and rule_version = p_rule_version;
  get diagnostics v_replaced = row_count;

  insert into crm.client_segments (
    client_id, reference_date, rule_version, run_id, segment, previous_segment, movement,
    revenue, orders, profit, units, distinct_products, first_purchase, last_purchase,
    percentile_value, percentile_frequency, score, position, base_size
  )
  with sales as (
    -- Cada pedido pago uma vez (a view já tira cancelados e estornados), só de cliente cadastrado.
    select ps.sale_order_id, ps.client_id, coalesce(ps.total_amount, 0) as amount, ps.sale_date
      from orders.v_paid_sales ps
      join contacts.clients c on c.id = ps.client_id
     where ps.sale_date <= p_reference_date
  ), items as (
    select s.client_id, s.sale_order_id, soi.product_id, soi.quantity,
           coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0)) as cmv,
           coalesce(pr.is_service, false) as is_service
      from sales s
      join orders.sale_order_items soi on soi.sale_order_id = s.sale_order_id
      left join catalog.products pr on pr.id = soi.product_id
  ), order_cmv as (
    select sale_order_id, sum(cmv) as cmv from items group by sale_order_id
  ), client_items as (
    select client_id,
           coalesce(sum(quantity) filter (where not is_service), 0) as units,
           count(distinct product_id) filter (where not is_service) as distinct_products
      from items
     group by client_id
  ), base as (
    select s.client_id,
           sum(s.amount) as revenue,
           count(distinct s.sale_order_id) as orders,
           sum(s.amount) - sum(coalesce(oc.cmv, 0)) as profit,
           min(s.sale_date) as first_purchase,
           max(s.sale_date) as last_purchase
      from sales s
      left join order_cmv oc on oc.sale_order_id = s.sale_order_id
     group by s.client_id
  ), percentiles as (
    select b.*,
           percent_rank() over (order by b.revenue) as pv,
           percent_rank() over (order by b.orders) as pf
      from base b
  ), scored as (
    -- Score arredondado: empates de verdade não viram diferença de ponto flutuante.
    select p.*, round((p.pv * 0.5 + p.pf * 0.5)::numeric, 6) as score
      from percentiles p
  ), ranked as (
    select s.*,
           row_number() over (order by s.score desc, s.revenue desc, s.orders desc, s.client_id asc) as position,
           count(*) over () as n
      from scored s
  ), previous as (
    select distinct on (cs.client_id) cs.client_id, cs.segment
      from crm.client_segments cs
     where cs.rule_version = p_rule_version
       and cs.reference_date < p_reference_date
     order by cs.client_id, cs.reference_date desc
  ), classified as (
    select r.*,
           case
             when r.position <= ceil(r.n / 3.0) then 'gold'
             when r.position <= ceil(r.n * 2.0 / 3.0) then 'silver'
             else 'bronze'
           end as segment
      from ranked r
  )
  select c.client_id, p_reference_date, p_rule_version, v_run_id, c.segment, pv.segment,
         case
           when pv.segment is null then 'new'
           when pv.segment = c.segment then 'kept'
           when (case c.segment when 'gold' then 3 when 'silver' then 2 else 1 end)
              > (case pv.segment when 'gold' then 3 when 'silver' then 2 else 1 end) then 'up'
           else 'down'
         end,
         round(c.revenue, 2), c.orders, round(c.profit, 2),
         coalesce(ci.units, 0), coalesce(ci.distinct_products, 0),
         c.first_purchase, c.last_purchase,
         round(c.pv::numeric, 6), round(c.pf::numeric, 6), c.score, c.position, c.n
    from classified c
    left join client_items ci on ci.client_id = c.client_id
    left join previous pv on pv.client_id = c.client_id;

  select count(*) as clients,
         count(*) filter (where segment = 'gold') as gold,
         count(*) filter (where segment = 'silver') as silver,
         count(*) filter (where segment = 'bronze') as bronze
    into v_counts
    from crm.client_segments
   where reference_date = p_reference_date and rule_version = p_rule_version;

  select count(*) into v_without
    from contacts.clients c
   where c.is_active
     and c.created_at::date <= p_reference_date
     and not exists (
       select 1 from crm.client_segments cs
        where cs.client_id = c.id and cs.reference_date = p_reference_date and cs.rule_version = p_rule_version
     );

  update crm.segment_runs
     set clients = v_counts.clients, gold = v_counts.gold, silver = v_counts.silver, bronze = v_counts.bronze,
         without_purchase = v_without, replaced = v_replaced,
         duration_ms = (extract(epoch from clock_timestamp() - v_started) * 1000)::integer
   where id = v_run_id;

  return jsonb_build_object(
    'run_id', v_run_id,
    'reference_date', p_reference_date,
    'rule_version', p_rule_version,
    'clients', v_counts.clients,
    'gold', v_counts.gold,
    'silver', v_counts.silver,
    'bronze', v_counts.bronze,
    'without_purchase', v_without,
    'replaced', v_replaced
  );
end;
$$;

-- ── Consentimento de WhatsApp (LGPD) ─────────────────────────────────────────

-- Situação atual por cliente; sem linha = consentimento não registrado.
create table if not exists crm.client_consents (
  client_id bigint primary key references contacts.clients (id),
  whatsapp_marketing text not null check (whatsapp_marketing in ('opt_in', 'opt_out')),
  source text not null check (source in ('manual', 'hyperflow')),
  note text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Toda mudança fica registrada (trilha de auditoria).
create table if not exists crm.client_consent_events (
  id bigint generated always as identity primary key,
  client_id bigint not null references contacts.clients (id),
  whatsapp_marketing text not null check (whatsapp_marketing in ('opt_in', 'opt_out')),
  source text not null check (source in ('manual', 'hyperflow')),
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists crm_client_consent_events_client_idx on crm.client_consent_events (client_id, created_at desc);

-- ── Campanhas ─────────────────────────────────────────────────────────────────

create table if not exists crm.campaigns (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  objective text not null check (objective in ('reactivation', 'promotion', 'launch', 'loyalty', 'service_notice')),
  category text not null check (category in ('marketing', 'utility')),
  template_name text not null check (template_name ~ '^[a-z0-9_]+$' and char_length(template_name) <= 512),
  template_language text not null default 'pt_BR',
  -- Origem de cada variável do template, na ordem ({{1}}, {{2}}…): first_name, full_name, segment.
  template_variables text[] not null default '{}',
  -- Filtros usados para montar o público (os mesmos da lista de clientes).
  filters jsonb not null,
  reference_date date not null,
  rule_version text not null,
  require_opt_in boolean not null default true,
  cooldown_days integer not null default 7 check (cooldown_days between 0 and 90),
  status text not null default 'draft' check (status in ('draft', 'approved', 'sending', 'done', 'cancelled')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  approved_by uuid,
  approved_at timestamptz,
  launched_by uuid,
  launched_at timestamptz,
  finished_at timestamptz,
  cancelled_by uuid,
  cancelled_at timestamptz,
  -- Publicidade nunca vai como Utilidade: só aviso de serviço pode ser Utilidade.
  check (category = 'marketing' or objective = 'service_notice')
);

create table if not exists crm.campaign_recipients (
  id bigint generated always as identity primary key,
  campaign_id bigint not null references crm.campaigns (id),
  client_id bigint not null references contacts.clients (id),
  name text not null,
  phone text not null,
  segment text,
  status text not null check (status in ('eligible', 'skipped', 'queued', 'sent', 'failed', 'cancelled')),
  skip_reason text check (skip_reason in ('invalid_phone', 'duplicate_phone', 'opt_out', 'no_opt_in', 'cooldown', 'inactive')),
  variables text[] not null default '{}',
  error text,
  queued_at timestamptz,
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (campaign_id, client_id)
);

create index if not exists crm_campaign_recipients_status_idx on crm.campaign_recipients (campaign_id, status);
create index if not exists crm_campaign_recipients_client_idx on crm.campaign_recipients (client_id, sent_at desc);
-- Um telefone recebe no máximo uma mensagem por campanha.
create unique index if not exists crm_campaign_recipients_phone_idx
  on crm.campaign_recipients (campaign_id, phone) where status <> 'skipped';

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema crm from anon, authenticated';
    execute 'revoke all on schema crm from anon, authenticated';
  end if;
end;
$$;

alter table crm.segment_runs enable row level security;
alter table crm.client_segments enable row level security;
alter table crm.client_consents enable row level security;
alter table crm.client_consent_events enable row level security;
alter table crm.campaigns enable row level security;
alter table crm.campaign_recipients enable row level security;

-- Primeira classificação (a rotina diária assume a partir daqui).
select crm.compute_client_segments((now() at time zone 'America/Sao_Paulo')::date, 'v1', 'manual', null);
