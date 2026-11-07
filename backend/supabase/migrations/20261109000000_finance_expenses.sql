-- Despesas, recorrências e orçamento (docs/financeiro/regras-de-negocio.md, RN-40 a RN-48 e RN-90 a RN-92).
-- Pagamento de despesa = saída em finance.transactions com reference_type 'expense' e reference_id da
-- despesa; o valor pago é a soma dessas saídas (pagamento parcial permitido, RN-43).

-- Modelo que gera as despesas futuras (RN-45). generated_through = última parcela já gerada: apagar uma
-- despesa gerada não faz ela voltar.
create table if not exists finance.expense_recurrences (
  id bigint generated always as identity primary key,
  description text not null,
  category text not null check (category in ('marketing', 'commercial', 'operational', 'administrative', 'taxes', 'financial', 'inventory', 'owner_withdrawal')),
  kind text not null check (kind in ('monthly', 'variable', 'periodic', 'installments')),
  amount numeric(14,2) not null check (amount > 0),
  due_day smallint not null check (due_day between 1 and 31),
  interval_months smallint not null default 1 check (interval_months between 1 and 60),
  start_month date not null check (extract(day from start_month) = 1),
  -- Parcelada: número de parcelas. Demais: fim opcional (último mês com lançamento).
  installments smallint check (installments between 2 and 120),
  end_month date check (extract(day from end_month) = 1),
  counterparty text,
  account_id bigint references finance.accounts (id),
  cost_type text not null default 'fixed' check (cost_type in ('fixed', 'variable')),
  is_acquisition_cost boolean not null default false,
  notes text,
  is_active boolean not null default true,
  generated_through integer not null default 0,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  check (kind <> 'installments' or installments is not null)
);

create table if not exists finance.expenses (
  id bigint generated always as identity primary key,
  description text not null,
  category text not null check (category in ('marketing', 'commercial', 'operational', 'administrative', 'taxes', 'financial', 'inventory', 'owner_withdrawal')),
  amount numeric(14,2) not null check (amount > 0),
  -- Competência = mês da DRE (sempre dia 1).
  competence_month date not null check (extract(day from competence_month) = 1),
  due_date date not null,
  counterparty text,
  -- Conta prevista para o pagamento (a conta real fica na saída do caixa).
  account_id bigint references finance.accounts (id),
  cost_type text not null default 'variable' check (cost_type in ('fixed', 'variable')),
  is_acquisition_cost boolean not null default false,
  notes text,
  recurrence_id bigint references finance.expense_recurrences (id),
  recurrence_seq integer,
  -- Valor variável ainda estimado (ajustado quando a conta chega).
  is_estimate boolean not null default false,
  -- Editada à mão: a edição da recorrência não mexe mais nela.
  is_custom boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  unique (recurrence_id, recurrence_seq)
);

create index if not exists finance_expenses_due_idx on finance.expenses (due_date);
create index if not exists finance_expenses_competence_idx on finance.expenses (competence_month, category);
create index if not exists finance_transactions_reference_idx on finance.transactions (reference_type, reference_id) where reference_type is not null;

-- Nota ou comprovante. Fica no banco e só sai pelo backend, para quem tem acesso a Despesas.
create table if not exists finance.expense_attachments (
  id bigint generated always as identity primary key,
  expense_id bigint not null references finance.expenses (id) on delete cascade,
  file_name text not null,
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  content bytea not null,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists finance_expense_attachments_expense_idx on finance.expense_attachments (expense_id);

-- Orçado por mês e categoria (RN-90).
create table if not exists finance.budgets (
  month date not null check (extract(day from month) = 1),
  category text not null check (category in ('marketing', 'commercial', 'operational', 'administrative', 'taxes', 'financial', 'inventory', 'owner_withdrawal')),
  amount numeric(14,2) not null check (amount >= 0),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (month, category)
);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on finance.expense_recurrences, finance.expenses, finance.expense_attachments, finance.budgets from anon, authenticated';
  end if;
end;
$$;

alter table finance.expense_recurrences enable row level security;
alter table finance.expenses enable row level security;
alter table finance.expense_attachments enable row level security;
alter table finance.budgets enable row level security;
