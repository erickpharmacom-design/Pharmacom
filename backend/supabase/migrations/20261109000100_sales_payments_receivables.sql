-- Venda: forma de pagamento, conta, taxa, entradas no caixa e fiado
-- (docs/financeiro/regras-de-negocio.md, RN-20 a RN-36).

-- Fiado aparece como forma de pagamento nas listas e exportações (RN-20).
alter table orders.abacatepay_payments drop constraint if exists abacatepay_payments_payment_type_check;
alter table orders.abacatepay_payments add constraint abacatepay_payments_payment_type_check
  check (payment_type = any (array['pix', 'credit_card', 'apple_pay', 'checkout', 'cash', 'fiado']));

-- Taxa paga pelo cliente por conta × forma × parcelas (RN-21/RN-22). Sem linha = sem taxa.
create table if not exists finance.payment_fees (
  account_id bigint not null references finance.accounts (id),
  method text not null check (method in ('pix', 'credit_card')),
  installments smallint not null check (installments between 1 and 12),
  fee_pct numeric(6,3) not null check (fee_pct >= 0 and fee_pct < 100),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (account_id, method, installments)
);

-- Taxas da InfinitePay medidas no banco em 07/11/2026 (o cliente pagou a mais no cartão).
insert into finance.payment_fees (account_id, method, installments, fee_pct)
select a.id, 'credit_card', v.installments, v.fee_pct
  from finance.accounts a,
       (values (1, 4.38), (3, 7.54), (6, 10.71), (12, 19.99)) as v(installments, fee_pct)
 where lower(a.name) = 'infinitepay'
on conflict do nothing;

-- Como a venda manual foi paga (as funções de venda gravam "Dinheiro"; o backend completa aqui).
create table if not exists finance.sale_payment_terms (
  payment_id bigint primary key references orders.abacatepay_payments (id),
  sale_order_id bigint not null references orders.sale_orders (id),
  method text not null check (method in ('pix', 'credit_card', 'fiado')),
  account_id bigint references finance.accounts (id),
  installments smallint not null default 1 check (installments between 1 and 12),
  fee_pct numeric(6,3) not null default 0,
  fee_value numeric(14,2) not null default 0,
  created_by uuid,
  created_at timestamptz not null default now()
);

-- Fiado: venda a prazo com vencimento único (RN-30). Recebimentos são entradas em
-- finance.transactions com reference_type 'receivable'.
create table if not exists finance.receivables (
  id bigint generated always as identity primary key,
  sale_order_id bigint not null unique references orders.sale_orders (id),
  payment_id bigint not null references orders.abacatepay_payments (id),
  amount numeric(14,2) not null check (amount > 0),
  due_date date not null,
  -- sale = vendida como fiado; marked = venda antiga corrigida para fiado (RN-35).
  origin text not null check (origin in ('sale', 'marked')),
  settled_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists finance_receivables_open_idx on finance.receivables (due_date) where settled_at is null;

-- Uma entrada por pagamento de venda e uma saída por estorno: reprocessar não duplica (RN-23 a RN-25).
create unique index if not exists finance_transactions_sale_once
  on finance.transactions (reference_type, reference_id)
  where reference_type in ('sale_payment', 'sale_refund');

-- RN-25: estorno ou contestação de venda que entrou no caixa gera a saída na mesma conta.
create or replace function finance.sale_refund_outflow() returns trigger
  language plpgsql
  set search_path = finance, orders, public
as $$
begin
  if new.status in ('refunded', 'disputed') and new.status is distinct from old.status then
    insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, occurred_at)
    select t.account_id, 'out', t.amount, 'sale_refund',
           case when new.status = 'refunded' then 'Estorno' else 'Contestação' end || ' da venda #' || new.sale_order_id,
           'sale_refund', new.id, now()
      from finance.transactions t
     where t.reference_type = 'sale_payment' and t.reference_id = new.id
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sale_refund_outflow on orders.abacatepay_payments;
create trigger trg_sale_refund_outflow
  after update of status on orders.abacatepay_payments
  for each row execute function finance.sale_refund_outflow();

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on finance.payment_fees, finance.sale_payment_terms, finance.receivables from anon, authenticated';
  end if;
end;
$$;

alter table finance.payment_fees enable row level security;
alter table finance.sale_payment_terms enable row level security;
alter table finance.receivables enable row level security;
