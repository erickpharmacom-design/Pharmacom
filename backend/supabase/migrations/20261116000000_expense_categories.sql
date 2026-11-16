-- Categorias de despesa cadastráveis (Parâmetros > Despesas > Categorias).
-- As 8 categorias fixas continuam sendo o "grupo" da despesa: é nelas que a DRE, o orçamento e o CMV
-- se baseiam. A categoria cadastrada pertence a um grupo e fica em subcategory_id; a despesa guarda
-- os dois (category = grupo, subcategory_id = categoria própria, opcional). Nada do que já existe muda.

create table if not exists finance.expense_categories (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  group_key text not null check (group_key in ('marketing', 'commercial', 'operational', 'administrative', 'taxes', 'financial', 'inventory', 'owner_withdrawal')),
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create unique index if not exists finance_expense_categories_name_idx on finance.expense_categories (lower(btrim(name)));

alter table finance.expenses add column if not exists subcategory_id bigint references finance.expense_categories (id);
alter table finance.expense_recurrences add column if not exists subcategory_id bigint references finance.expense_categories (id);

create index if not exists finance_expenses_subcategory_idx on finance.expenses (subcategory_id) where subcategory_id is not null;
create index if not exists finance_expense_recurrences_subcategory_idx on finance.expense_recurrences (subcategory_id) where subcategory_id is not null;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on finance.expense_categories from anon, authenticated';
  end if;
end;
$$;

alter table finance.expense_categories enable row level security;
