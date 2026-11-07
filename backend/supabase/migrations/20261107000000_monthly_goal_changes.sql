-- Histórico de alterações da meta de faturamento do mês (orders.monthly_goals).
-- O gatilho grava toda criação, mudança de valor e exclusão, venha do painel ou direto do banco,
-- junto com quanto o mês da meta já tinha faturado na hora: assim dá para ver se a meta foi
-- baixada perto do fim do mês para "bater".
create table if not exists orders.monthly_goal_changes (
  id bigint generated always as identity primary key,
  goal_month date not null,
  -- null: a meta foi criada nesta alteração.
  old_revenue_goal numeric,
  -- null: a meta foi apagada nesta alteração.
  new_revenue_goal numeric,
  -- E-mail de quem alterou pelo painel; alterações fora do painel ficam marcadas como tal.
  changed_by text not null,
  changed_at timestamptz not null default now(),
  -- Faturado (vendas pagas) no mês da meta até o momento da alteração.
  revenue_at_change numeric not null default 0
);

create index if not exists monthly_goal_changes_month_idx
  on orders.monthly_goal_changes (goal_month, changed_at desc);

create or replace function orders.log_monthly_goal_change()
returns trigger
language plpgsql
-- Grava no histórico mesmo quando quem altera a meta não tem acesso à tabela de histórico.
security definer
set search_path = pg_catalog, orders
as $$
declare
  v_month date := case when tg_op = 'DELETE' then old.goal_month else new.goal_month end;
  v_revenue numeric;
begin
  if tg_op = 'UPDATE' and new.revenue_goal is not distinct from old.revenue_goal then
    return null;
  end if;

  select coalesce(sum(ps.total_amount), 0)
    into v_revenue
    from orders.v_paid_sales ps
   where ps.sale_date >= v_month
     and ps.sale_date < (v_month + interval '1 month')::date;

  insert into orders.monthly_goal_changes (goal_month, old_revenue_goal, new_revenue_goal, changed_by, revenue_at_change)
  values (
    v_month,
    case when tg_op = 'INSERT' then null else old.revenue_goal end,
    case when tg_op = 'DELETE' then null else new.revenue_goal end,
    -- O backend define hub.goal_changed_by na mesma transação; sem ele, a alteração não veio do painel.
    coalesce(nullif(current_setting('hub.goal_changed_by', true), ''), 'Fora do painel (' || session_user || ')'),
    v_revenue
  );
  return null;
end;
$$;

drop trigger if exists monthly_goals_log_change on orders.monthly_goals;
create trigger monthly_goals_log_change
  after insert or update of revenue_goal or delete on orders.monthly_goals
  for each row execute function orders.log_monthly_goal_change();

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on orders.monthly_goal_changes from anon, authenticated';
  end if;
end;
$$;

alter table orders.monthly_goal_changes enable row level security;
