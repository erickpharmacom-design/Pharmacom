-- Alíquota efetiva de impostos sobre vendas de cada mês (a do DAS, informada pelo contador).
-- O painel aplica no faturamento do mês. Mês sem linha usa a do último mês informado (estimativa).
create table if not exists hub.monthly_tax_rates (
  month date primary key check (month = date_trunc('month', month)::date),
  rate_pct numeric(5,2) not null check (rate_pct >= 0 and rate_pct <= 100),
  updated_by text,
  updated_at timestamptz not null default now()
);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on hub.monthly_tax_rates from anon, authenticated';
  end if;
end;
$$;
