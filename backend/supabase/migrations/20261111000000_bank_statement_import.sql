-- Importação de extrato e conciliação (RN-14, RN-15, issue #35).
-- Cada linha do extrato (OFX da InfinitePay, CSV do Mercado Pago) entra uma vez por conta e fica
-- pendente até alguém conferir na tela de conciliação: aí vira (ou se liga a) uma movimentação
-- do livro-caixa, ou é ignorada. Reimportar o mesmo período não duplica (external_key).

create table if not exists finance.statement_imports (
  id bigint generated always as identity primary key,
  account_id bigint not null references finance.accounts (id),
  file_name text not null,
  format text not null check (format in ('ofx', 'mercadopago_csv')),
  period_start date not null,
  period_end date not null,
  -- Saldo no início e no fim do período, quando o arquivo traz (o CSV do Mercado Pago traz).
  opening_balance numeric(14,2),
  closing_balance numeric(14,2),
  lines_total int not null,
  lines_new int not null,
  created_by uuid references sessions_hub.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists finance.statement_lines (
  id bigint generated always as identity primary key,
  account_id bigint not null references finance.accounts (id),
  import_id bigint not null references finance.statement_imports (id),
  external_key text not null,
  posted_at timestamptz not null,
  -- O CSV do Mercado Pago só tem a data: a linha fica ao meio-dia de Brasília.
  has_time boolean not null,
  -- Positivo = entrada, negativo = saída.
  amount numeric(14,2) not null check (amount <> 0),
  description text not null,
  memo text,
  bank_ref text,
  balance_after numeric(14,2),
  status text not null default 'pending' check (status in ('pending', 'posted', 'ignored')),
  -- Como foi conferida: existing = ligada a uma movimentação que já estava no HUB.
  action text check (action in ('existing', 'sale', 'transfer', 'external_transfer', 'withdrawal', 'expense', 'other')),
  transaction_id bigint references finance.transactions (id) on delete set null,
  -- true = a movimentação nasceu desta linha (desfazer apaga); false = já existia (desfazer só desliga).
  created_transaction boolean not null default false,
  counterpart_line_id bigint references finance.statement_lines (id) on delete set null,
  decided_by uuid references sessions_hub.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (account_id, external_key),
  check ((status = 'posted') = (action is not null))
);

create index if not exists finance_statement_lines_pending_idx on finance.statement_lines (account_id, posted_at) where status = 'pending';
-- Uma movimentação do livro-caixa concilia com uma linha só.
create unique index if not exists finance_statement_lines_transaction_once on finance.statement_lines (transaction_id) where transaction_id is not null;

-- Movimentação apagada em outra tela (Contas, Despesas, estorno): a linha volta para conferir.
create or replace function finance.statement_line_unlink() returns trigger
  language plpgsql
  set search_path = finance, public
as $$
begin
  update finance.statement_lines
     set status = 'pending', action = null, transaction_id = null, created_transaction = false,
         counterpart_line_id = null, decided_by = null, decided_at = null
   where transaction_id = old.id;
  return old;
end;
$$;

drop trigger if exists trg_statement_line_unlink on finance.transactions;
create trigger trg_statement_line_unlink
  before delete on finance.transactions
  for each row execute function finance.statement_line_unlink();

alter table finance.statement_imports enable row level security;
alter table finance.statement_lines enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on finance.statement_imports, finance.statement_lines from anon, authenticated';
  end if;
end;
$$;
