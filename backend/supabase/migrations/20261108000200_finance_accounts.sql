-- Contas financeiras e livro-caixa (docs/financeiro/regras-de-negocio.md, RN-10 a RN-13).
-- finance.accounts e finance.transactions já existiam (pagamento a parceiros em dinheiro).

-- Saldo inicial vale no início do dia de abertura; só movimentações a partir dele entram no saldo.
alter table finance.accounts add column if not exists opening_date date;
-- Caixa central (Mercado Pago): para onde vão as transferências das contas de recebimento.
alter table finance.accounts add column if not exists is_central boolean not null default false;
alter table finance.accounts add column if not exists updated_by uuid;
update finance.accounts set opening_date = created_at::date where opening_date is null;
alter table finance.accounts alter column opening_date set not null;
alter table finance.accounts alter column opening_date set default current_date;
create unique index if not exists finance_accounts_one_central on finance.accounts (is_central) where is_central;

-- Transferência = duas linhas (saída e entrada) com o mesmo transfer_id. Não é receita nem despesa.
alter table finance.transactions add column if not exists transfer_id uuid;
create index if not exists finance_transactions_transfer_idx on finance.transactions (transfer_id) where transfer_id is not null;

-- Conta de teste sem movimentação sai de uso (não é apagada).
update finance.accounts
   set is_active = false, updated_at = now(),
       notes = trim(coalesce(notes, '') || ' · Desativada em 08/11/2026: substituída pelas contas reais.')
 where name = 'Caixa Principal'
   and not exists (select 1 from finance.transactions t where t.account_id = accounts.id);

-- Contas reais (RN-10/RN-11). Mercado Pago com o saldo informado pelo cliente; as demais
-- começam zeradas e o saldo é ajustado na tela.
insert into finance.accounts (name, account_type, opening_balance, opening_date, is_central, notes)
select v.name, 'wallet', v.balance, date '2026-11-07', v.central, v.notes
  from (values
    ('Mercado Pago', 40683.02, true, 'Caixa central'),
    ('InfinitePay', 0, false, 'Conta de recebimento'),
    ('PicPay', 0, false, 'Conta de recebimento')
  ) as v(name, balance, central, notes)
 where not exists (select 1 from finance.accounts a where lower(a.name) = lower(v.name));
