-- Pacote 5 do financeiro (docs/financeiro/regras-de-negocio.md):
--   metas financeiras que começam em branco (RN-110, RN-111) e
--   % de crescimento dos cenários da projeção de 6 meses (RN-84).
-- DRE completa, caixa, rentabilidade e exportação só leem tabelas que já existem.

-- Uma linha só. Meta em branco (null) não gera alerta.
create table if not exists finance.goals (
  id boolean primary key default true check (id),
  gross_margin_min numeric(6, 2) check (gross_margin_min is null or gross_margin_min between -100 and 100),
  ebitda_margin_min numeric(6, 2) check (ebitda_margin_min is null or ebitda_margin_min between -100 and 100),
  cash_min numeric(14, 2) check (cash_min is null or cash_min >= 0),
  runway_min_months numeric(6, 1) check (runway_min_months is null or runway_min_months >= 0),
  cac_max numeric(14, 2) check (cac_max is null or cac_max >= 0),
  mer_min numeric(8, 2) check (mer_min is null or mer_min >= 0),
  updated_by uuid references sessions_hub.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists finance.projection_settings (
  id boolean primary key default true check (id),
  pessimistic_pct numeric(6, 2) not null default -5 check (pessimistic_pct between -100 and 100),
  base_pct numeric(6, 2) not null default 0 check (base_pct between -100 and 100),
  optimistic_pct numeric(6, 2) not null default 5 check (optimistic_pct between -100 and 100),
  updated_by uuid references sessions_hub.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
