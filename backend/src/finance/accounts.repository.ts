import type { Pool } from 'pg';

// Contas e livro-caixa (RN-10 a RN-13). Dia de uma movimentação = data no horário de Brasília.
// Saldo = saldo inicial (no início do dia de abertura) + entradas − saídas a partir da abertura.

const DAY = `(t.occurred_at at time zone 'America/Sao_Paulo')::date`;
/** Movimentação lançada com uma data: fica ao meio-dia de Brasília daquele dia. */
const AT_NOON = (param: string) => `((${param}::date + time '12:00') at time zone 'America/Sao_Paulo')`;

export const ACCOUNT_TYPES = ['wallet', 'bank', 'cash', 'other'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface Account {
  id: number;
  name: string;
  account_type: AccountType;
  is_central: boolean;
  is_active: boolean;
  notes: string | null;
  opening_balance: number;
  opening_date: string;
  /** Saldo no fim do dia consultado; null se a conta ainda não estava aberta. */
  balance: number | null;
  total_in: number;
  total_out: number;
  last_movement: string | null;
}

export interface AccountInput {
  name: string;
  account_type: AccountType;
  is_central: boolean;
  is_active: boolean;
  notes: string | null;
  opening_balance: number;
  opening_date: string;
}

export interface Transaction {
  id: number;
  account_id: number;
  account_name: string;
  transaction_type: 'in' | 'out';
  amount: number;
  category: string;
  description: string | null;
  reference_type: string | null;
  reference_id: number | null;
  transfer_id: string | null;
  /** Na transferência: a outra conta. */
  counterpart_account: string | null;
  user_email: string | null;
  date: string;
  created_at: string;
}

export interface Statement {
  /** Saldo da conta no início do período, ou o saldo inicial se ela abriu depois (só com uma conta escolhida). */
  balance_before: number | null;
  transactions: Transaction[];
}

export interface MovementInput {
  account_id: number;
  transaction_type: 'in' | 'out';
  amount: number;
  date: string;
  category: string;
  description: string | null;
}

export interface TransferInput {
  from_account_id: number;
  to_account_id: number;
  amount: number;
  date: string;
  description: string | null;
}

export type DeleteResult = 'deleted' | 'not_found' | 'linked';

export interface AccountsRepository {
  listAccounts(date: string): Promise<Account[]>;
  createAccount(input: AccountInput, userId: string): Promise<number>;
  updateAccount(id: number, input: AccountInput, userId: string): Promise<boolean>;
  statement(range: { accountId: number | null; startDate: string; endDate: string }): Promise<Statement>;
  createMovement(input: MovementInput, userId: string): Promise<number>;
  createTransfer(input: TransferInput, userId: string): Promise<string>;
  /** Só lançamentos manuais (e transferências, as duas pontas). Pagamento a parceiro se desfaz na tela dele. */
  deleteTransaction(id: number, userId: string): Promise<DeleteResult>;
}

const ACCOUNT_COLUMNS = `a.id::int, a.name, a.account_type, a.is_central, a.is_active, a.notes,
  a.opening_balance::float8 as opening_balance, to_char(a.opening_date, 'YYYY-MM-DD') as opening_date`;

// Toda criação, edição e remoção vai para hub.audit_log (RN-07), no mesmo comando da gravação.
const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';

export function createPgAccountsRepository(db: Pick<Pool, 'query'>): AccountsRepository {
  return {
    async listAccounts(date) {
      const { rows } = await db.query<Account>(
        `select ${ACCOUNT_COLUMNS},
                case when a.opening_date <= $1::date
                     then round(a.opening_balance + coalesce(m.total_in, 0) - coalesce(m.total_out, 0), 2)::float8 end as balance,
                coalesce(m.total_in, 0)::float8 as total_in,
                coalesce(m.total_out, 0)::float8 as total_out,
                to_char(m.last_movement, 'YYYY-MM-DD') as last_movement
           from finance.accounts a
           left join lateral (
             select sum(t.amount) filter (where t.transaction_type = 'in') as total_in,
                    sum(t.amount) filter (where t.transaction_type = 'out') as total_out,
                    max(${DAY}) as last_movement
               from finance.transactions t
              where t.account_id = a.id and ${DAY} between a.opening_date and $1::date
           ) m on true
          order by a.is_active desc, a.is_central desc, lower(a.name)`,
        [date],
      );
      return rows;
    },

    async createAccount(input, userId) {
      // Só uma conta é o caixa central.
      if (input.is_central) await db.query('update finance.accounts set is_central = false where is_central');
      const { rows } = await db.query<{ id: number }>(
        `with created as (
           insert into finance.accounts (name, account_type, is_central, is_active, notes, opening_balance, opening_date, updated_by)
           values ($2, $3, $4, $5, $6, $7, $8::date, $1::uuid)
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'accounts', 'create', 'account', id::text, to_jsonb(created) from created
         )
         select id::int from created`,
        [userId, input.name, input.account_type, input.is_central, input.is_active, input.notes, input.opening_balance, input.opening_date],
      );
      return rows[0].id;
    },

    async updateAccount(id, input, userId) {
      if (input.is_central) await db.query('update finance.accounts set is_central = false where is_central and id <> $1', [id]);
      const { rows } = await db.query(
        `with before as (
           select * from finance.accounts where id = $2
         ), updated as (
           update finance.accounts
              set name = $3, account_type = $4, is_central = $5, is_active = $6, notes = $7,
                  opening_balance = $8, opening_date = $9::date, updated_by = $1::uuid, updated_at = now()
            where id = $2
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'accounts', 'edit', 'account', u.id::text,
                  jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', to_jsonb(u))
             from updated u
         )
         select id from updated`,
        [userId, id, input.name, input.account_type, input.is_central, input.is_active, input.notes, input.opening_balance, input.opening_date],
      );
      return rows.length > 0;
    },

    async statement({ accountId, startDate, endDate }) {
      const { rows } = await db.query<Transaction>(
        `select t.id::int, t.account_id::int, a.name as account_name, t.transaction_type, t.amount::float8 as amount,
                t.category, t.description, t.reference_type, t.reference_id::int, t.transfer_id::text,
                other.name as counterpart_account, u.email as user_email,
                to_char(${DAY}, 'YYYY-MM-DD') as date, t.created_at
           from finance.transactions t
           join finance.accounts a on a.id = t.account_id
           left join sessions_hub.users u on u.id = t.user_id
           left join lateral (
             select oa.name from finance.transactions o join finance.accounts oa on oa.id = o.account_id
              where o.transfer_id = t.transfer_id and o.id <> t.id limit 1
           ) other on t.transfer_id is not null
          where ${DAY} between $2::date and $3::date
            and ${DAY} >= a.opening_date
            and ($1::bigint is null or t.account_id = $1)
          order by ${DAY}, t.occurred_at, t.id`,
        [accountId, startDate, endDate],
      );
      if (accountId === null) return { balance_before: null, transactions: rows };

      const { rows: before } = await db.query<{ balance: number | null }>(
        // Período que começa antes da abertura parte do saldo inicial.
        `select round(a.opening_balance + coalesce((
                  select sum(case when t.transaction_type = 'in' then t.amount else -t.amount end)
                    from finance.transactions t
                   where t.account_id = a.id and ${DAY} >= a.opening_date and ${DAY} < $2::date), 0), 2)::float8 as balance
           from finance.accounts a where a.id = $1`,
        [accountId, startDate],
      );
      return { balance_before: before[0]?.balance ?? null, transactions: rows };
    },

    async createMovement(input, userId) {
      const { rows } = await db.query<{ id: number }>(
        `with created as (
           insert into finance.transactions (account_id, transaction_type, amount, category, description, user_id, occurred_at)
           values ($2, $3, $4, $5, $6, $1::uuid, ${AT_NOON('$7')})
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'accounts', 'create', 'transaction', id::text, to_jsonb(created) from created
         )
         select id::int from created`,
        [userId, input.account_id, input.transaction_type, input.amount, input.category, input.description, input.date],
      );
      return rows[0].id;
    },

    async createTransfer(input, userId) {
      const { rows } = await db.query<{ transfer_id: string }>(
        `with ids as (select gen_random_uuid() as transfer_id), created as (
           insert into finance.transactions (account_id, transaction_type, amount, category, description, user_id, occurred_at, transfer_id)
           select v.account_id, v.kind, $4, 'transfer', $5, $1::uuid, ${AT_NOON('$6')}, ids.transfer_id
             from ids, (values ($2::bigint, 'out'), ($3::bigint, 'in')) as v(account_id, kind)
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'accounts', 'create', 'transfer', ids.transfer_id::text,
                  (select jsonb_agg(to_jsonb(c)) from created c)
             from ids
         )
         select transfer_id::text from ids`,
        [userId, input.from_account_id, input.to_account_id, input.amount, input.description, input.date],
      );
      return rows[0].transfer_id;
    },

    async deleteTransaction(id, userId) {
      const { rows: found } = await db.query<{ reference_type: string | null; transfer_id: string | null }>(
        'select reference_type, transfer_id::text from finance.transactions where id = $1',
        [id],
      );
      if (!found[0]) return 'not_found';
      if (found[0].reference_type) return 'linked';
      // A cópia completa vai para a auditoria antes de sair do livro-caixa.
      await db.query(
        `with removed as (
           delete from finance.transactions
            where reference_type is null
              and (id = $2 or (transfer_id is not null and transfer_id = (select transfer_id from finance.transactions where id = $2)))
           returning *
         )
         ${AUDIT}
         select $1::uuid, 'accounts', 'delete',
                case when bool_or(transfer_id is not null) then 'transfer' else 'transaction' end,
                $2::text, jsonb_agg(to_jsonb(r))
           from removed r
         having count(*) > 0`,
        [userId, id],
      );
      return 'deleted';
    },
  };
}
