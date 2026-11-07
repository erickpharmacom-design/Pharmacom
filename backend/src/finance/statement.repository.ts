import type { Pool, PoolClient } from 'pg';
import type { ParsedStatement } from './statement-parse.js';
import type { LineAction, MatchExpense, MatchLine, MatchSale, MatchTransaction } from './statement-match.js';

// Extratos importados e conciliação (RN-14, RN-15). Toda decisão vai para hub.audit_log (RN-07).

const SP_DAY = (column: string) => `(${column} at time zone 'America/Sao_Paulo')::date`;
const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';

export type LineStatus = 'pending' | 'posted' | 'ignored';

export interface StatementLineRow extends MatchLine {
  date: string;
  has_time: boolean;
  balance_after: number | null;
  status: LineStatus;
  action: Exclude<LineAction, 'ignore'> | null;
  transaction_id: number | null;
  created_transaction: boolean;
  counterpart_line_id: number | null;
  /** O que a linha virou no HUB (posted). */
  result_label: string | null;
  result_category: string | null;
  sale_order_id: number | null;
  decided_by_email: string | null;
  decided_at: string | null;
}

export interface AccountSummary {
  account_id: number;
  name: string;
  is_active: boolean;
  opening_date: string;
  opening_balance: number;
  pending: number;
  posted: number;
  ignored: number;
  first_day: string | null;
  last_day: string | null;
  /** Linhas antes da abertura da conta: lançadas, ficam fora do saldo. */
  before_opening: number;
  /** Último saldo informado pelo banco (CSV do Mercado Pago) e o dia dele. */
  bank_balance: number | null;
  bank_balance_day: string | null;
  /** Saldo do primeiro dia importado, antes da primeira linha (quando o arquivo traz). */
  bank_opening_balance: number | null;
  bank_opening_day: string | null;
  last_import_at: string | null;
}

export interface ImportResult {
  import_id: number;
  lines_total: number;
  lines_new: number;
}

export type ApplyItem =
  | { line_id: number; action: 'existing'; transaction_id: number }
  | { line_id: number; action: 'sale'; payment_id: number }
  | { line_id: number; action: 'transfer'; counterpart_line_id: number }
  | { line_id: number; action: 'expense'; expense_id: number }
  | { line_id: number; action: 'external_transfer' | 'withdrawal' | 'other'; category: string }
  | { line_id: number; action: 'ignore' };

export type ApplyResult = { ok: true } | { ok: false; message: string };

export interface MatchData {
  transactions: MatchTransaction[];
  sales: MatchSale[];
  expenses: MatchExpense[];
  cardAutoSince: Record<number, string | null>;
}

export interface StatementRepository {
  importStatement(input: { accountId: number; fileName: string; parsed: ParsedStatement }, userId: string): Promise<ImportResult>;
  accountExists(accountId: number): Promise<boolean>;
  summaries(): Promise<AccountSummary[]>;
  listLines(filter: { accountId: number | null; status: LineStatus; startDate: string | null; endDate: string | null }): Promise<StatementLineRow[]>;
  /** Linhas pendentes de todas as contas (as transferências cruzam contas). */
  pendingLines(): Promise<MatchLine[]>;
  matchData(range: { startDate: string; endDate: string }): Promise<MatchData>;
  /** Opções para trocar a sugestão de uma linha (busca por nome ou número do pedido). */
  options(lineId: number, query: string | null): Promise<{ line: MatchLine | null; sales: MatchSale[]; transactions: MatchTransaction[]; expenses: MatchExpense[]; lines: MatchLine[] }>;
  apply(item: ApplyItem, userId: string): Promise<ApplyResult>;
  undo(lineId: number, userId: string): Promise<ApplyResult>;
}

const LINE_COLUMNS = `l.id::int, l.account_id::int, l.posted_at, l.amount::float8 as amount, l.description, l.memo, l.bank_ref`;

const SALE_COLUMNS = `p.id::int as payment_id, so.id::int as sale_order_id, so.total_amount::float8 as total,
  coalesce(p.paid_at, so.created_at) as at, c.full_name as client_name, p.payment_type as method`;
/** Venda paga que ainda não entrou no caixa (nem como venda, nem como fiado). */
const SALE_WITHOUT_INFLOW = `p.payment_status = 'paid' and so.total_amount > 0
  and not exists (select 1 from finance.transactions t where t.reference_type = 'sale_payment' and t.reference_id = p.id)
  and not exists (select 1 from finance.receivables r where r.sale_order_id = so.id)`;

const TRANSACTION_COLUMNS = `t.id::int, t.account_id::int, t.transaction_type, t.amount::float8 as amount, t.occurred_at,
  coalesce(t.description, t.category) as label`;
const NOT_RECONCILED = `not exists (select 1 from finance.statement_lines sl where sl.transaction_id = t.id)`;

const EXPENSE_COLUMNS = `e.id::int, e.description, e.counterparty,
  (e.amount - coalesce((select sum(t.amount) from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id), 0))::float8 as remaining,
  to_char(e.due_date, 'YYYY-MM-DD') as due_date`;
const EXPENSE_OPEN = `e.amount > coalesce((select sum(t.amount) from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id), 0)`;

class Refused extends Error {}

export function createPgStatementRepository(pool: Pick<Pool, 'query' | 'connect'>): StatementRepository {
  const inTransaction = async <T>(fn: (db: PoolClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const value = await fn(client);
      await client.query('commit');
      return value;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };

  /** Linha pendente travada para a decisão; recusa se já foi conferida. */
  const lockPending = async (db: PoolClient, lineId: number) => {
    const { rows } = await db.query<MatchLine & { status: LineStatus }>(
      `select ${LINE_COLUMNS}, l.status from finance.statement_lines l where l.id = $1 for update`,
      [lineId],
    );
    const line = rows[0];
    if (!line) throw new Refused('Linha do extrato não encontrada.');
    if (line.status !== 'pending') throw new Refused('Esta linha já foi conferida.');
    return line;
  };

  const post = (db: PoolClient, lineId: number, userId: string, fields: { action: string; transactionId: number | null; created: boolean; counterpart?: number | null }) =>
    db.query(
      `with updated as (
         update finance.statement_lines
            set status = 'posted', action = $3, transaction_id = $4, created_transaction = $5, counterpart_line_id = $6,
                decided_by = $1::uuid, decided_at = now()
          where id = $2
         returning *
       )
       ${AUDIT} select $1::uuid, 'accounts', 'edit', 'statement_line', id::text, to_jsonb(updated) from updated`,
      [userId, lineId, fields.action, fields.transactionId, fields.created, fields.counterpart ?? null],
    );

  /** Nova movimentação no livro-caixa na data/hora da linha. */
  const insertTransaction = async (
    db: PoolClient,
    line: MatchLine,
    userId: string,
    fields: { category: string; description: string; referenceType?: string; referenceId?: number; transferId?: string },
  ) => {
    const { rows } = await db.query<{ id: number }>(
      `insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, user_id, occurred_at, transfer_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8::uuid, $9, $10::uuid)
       returning id::int`,
      [
        line.account_id,
        line.amount > 0 ? 'in' : 'out',
        Math.abs(line.amount),
        fields.category,
        fields.description.slice(0, 300),
        fields.referenceType ?? null,
        fields.referenceId ?? null,
        userId,
        line.posted_at,
        fields.transferId ?? null,
      ],
    );
    return rows[0].id;
  };

  const sameMoney = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.005;

  const applyIn = async (db: PoolClient, item: ApplyItem, userId: string) => {
    const line = await lockPending(db, item.line_id);
    const type = line.amount > 0 ? 'in' : 'out';
    switch (item.action) {
      case 'ignore': {
        await db.query(
          `with updated as (
             update finance.statement_lines set status = 'ignored', decided_by = $1::uuid, decided_at = now() where id = $2 returning *
           )
           ${AUDIT} select $1::uuid, 'accounts', 'edit', 'statement_line', id::text, to_jsonb(updated) from updated`,
          [userId, line.id],
        );
        return;
      }
      case 'existing': {
        const { rows } = await db.query<{ account_id: number; transaction_type: string; amount: number; linked: boolean }>(
          `select t.account_id::int, t.transaction_type, t.amount::float8 as amount, not ${NOT_RECONCILED} as linked
             from finance.transactions t where t.id = $1 for update`,
          [item.transaction_id],
        );
        const found = rows[0];
        if (!found) throw new Refused('Movimentação não encontrada.');
        if (found.linked) throw new Refused('Essa movimentação já está ligada a outra linha do extrato.');
        if (found.account_id !== line.account_id || found.transaction_type !== type || !sameMoney(found.amount, line.amount)) {
          throw new Refused('A movimentação precisa ser da mesma conta, do mesmo tipo e do mesmo valor.');
        }
        await post(db, line.id, userId, { action: 'existing', transactionId: item.transaction_id, created: false });
        return;
      }
      case 'sale': {
        if (type !== 'in') throw new Refused('Só uma entrada pode ser ligada a uma venda.');
        const { rows } = await db.query<{ sale_order_id: number; total: number; ok: boolean }>(
          `select so.id::int as sale_order_id, so.total_amount::float8 as total, (${SALE_WITHOUT_INFLOW}) as ok
             from orders.abacatepay_payments p join orders.sale_orders so on so.id = p.sale_order_id
            where p.id = $1 for update of p`,
          [item.payment_id],
        );
        const sale = rows[0];
        if (!sale) throw new Refused('Venda não encontrada.');
        if (!sale.ok) throw new Refused(`A venda #${sale.sale_order_id} não está paga ou já entrou no caixa.`);
        if (!sameMoney(sale.total, line.amount)) throw new Refused(`O valor da venda #${sale.sale_order_id} é diferente do valor da linha.`);
        const transactionId = await insertTransaction(db, line, userId, {
          category: 'sale',
          description: `Venda #${sale.sale_order_id} · extrato`,
          referenceType: 'sale_payment',
          referenceId: item.payment_id,
        });
        await post(db, line.id, userId, { action: 'sale', transactionId, created: true });
        return;
      }
      case 'transfer': {
        if (item.counterpart_line_id === line.id) throw new Refused('Escolha a linha da outra conta.');
        const other = await lockPending(db, item.counterpart_line_id);
        if (other.account_id === line.account_id) throw new Refused('A transferência precisa ser entre duas contas diferentes.');
        if (Math.abs(other.amount + line.amount) >= 0.005) throw new Refused('A outra ponta precisa ter o mesmo valor, com sinal oposto.');
        const { rows } = await db.query<{ id: string; from_name: string; to_name: string }>(
          `select gen_random_uuid()::text as id,
                  (select name from finance.accounts where id = $1) as from_name,
                  (select name from finance.accounts where id = $2) as to_name`,
          [line.amount < 0 ? line.account_id : other.account_id, line.amount < 0 ? other.account_id : line.account_id],
        );
        const { id: transferId, from_name: fromName, to_name: toName } = rows[0];
        const description = `${fromName} → ${toName} · extrato`;
        const mine = await insertTransaction(db, line, userId, { category: 'transfer', description, transferId });
        const theirs = await insertTransaction(db, other, userId, { category: 'transfer', description, transferId });
        await post(db, line.id, userId, { action: 'transfer', transactionId: mine, created: true, counterpart: other.id });
        await post(db, other.id, userId, { action: 'transfer', transactionId: theirs, created: true, counterpart: line.id });
        return;
      }
      case 'expense': {
        if (type !== 'out') throw new Refused('Só uma saída paga despesa.');
        const { rows } = await db.query<MatchExpense>(`select ${EXPENSE_COLUMNS} from finance.expenses e where e.id = $1 for update`, [item.expense_id]);
        const expense = rows[0];
        if (!expense) throw new Refused('Despesa não encontrada.');
        if (expense.remaining < Math.abs(line.amount) - 0.005) throw new Refused('O valor da linha passa do que falta pagar da despesa.');
        const transactionId = await insertTransaction(db, line, userId, {
          category: 'expense',
          description: expense.description,
          referenceType: 'expense',
          referenceId: expense.id,
        });
        await post(db, line.id, userId, { action: 'expense', transactionId, created: true });
        return;
      }
      default: {
        if (item.action === 'withdrawal' && type !== 'out') throw new Refused('Retirada de sócio é uma saída.');
        const category = item.category.trim();
        if (!category) throw new Refused('Escolha a categoria.');
        const transactionId = await insertTransaction(db, line, userId, { category, description: line.memo ? `${line.description} · ${line.memo}` : line.description });
        await post(db, line.id, userId, { action: item.action, transactionId, created: true });
      }
    }
  };

  return {
    async accountExists(accountId) {
      const { rows } = await pool.query('select 1 from finance.accounts where id = $1', [accountId]);
      return rows.length > 0;
    },

    async importStatement({ accountId, fileName, parsed }, userId) {
      return inTransaction(async (db) => {
        const { rows } = await db.query<{ id: number }>(
          `insert into finance.statement_imports (account_id, file_name, format, period_start, period_end, opening_balance, closing_balance, lines_total, lines_new, created_by)
           values ($1, $2, $3, $4::date, $5::date, $6, $7, $8, 0, $9::uuid) returning id::int`,
          [accountId, fileName, parsed.format, parsed.period_start, parsed.period_end, parsed.opening_balance, parsed.closing_balance, parsed.lines.length, userId],
        );
        const importId = rows[0].id;
        const { rowCount } = await db.query(
          `insert into finance.statement_lines (account_id, import_id, external_key, posted_at, has_time, amount, description, memo, bank_ref, balance_after)
           select $1, $2, x.external_key, x.posted_at, x.has_time, x.amount, x.description, x.memo, x.bank_ref, x.balance_after
             from jsonb_to_recordset($3::jsonb) as x(external_key text, posted_at timestamptz, has_time boolean, amount numeric,
                                                     description text, memo text, bank_ref text, balance_after numeric)
           on conflict (account_id, external_key) do nothing`,
          [accountId, importId, JSON.stringify(parsed.lines)],
        );
        const linesNew = rowCount ?? 0;
        await db.query(
          `with updated as (update finance.statement_imports set lines_new = $3 where id = $2 returning *)
           ${AUDIT} select $1::uuid, 'accounts', 'create', 'statement_import', id::text, to_jsonb(updated) from updated`,
          [userId, importId, linesNew],
        );
        return { import_id: importId, lines_total: parsed.lines.length, lines_new: linesNew };
      });
    },

    async summaries() {
      const { rows } = await pool.query<AccountSummary>(
        `select a.id::int as account_id, a.name, a.is_active, to_char(a.opening_date, 'YYYY-MM-DD') as opening_date,
                a.opening_balance::float8 as opening_balance,
                count(l.id) filter (where l.status = 'pending')::int as pending,
                count(l.id) filter (where l.status = 'posted')::int as posted,
                count(l.id) filter (where l.status = 'ignored')::int as ignored,
                to_char(min(${SP_DAY('l.posted_at')}), 'YYYY-MM-DD') as first_day,
                to_char(max(${SP_DAY('l.posted_at')}), 'YYYY-MM-DD') as last_day,
                count(l.id) filter (where l.status = 'posted' and ${SP_DAY('l.posted_at')} < a.opening_date)::int as before_opening,
                last_bal.balance_after::float8 as bank_balance, to_char(${SP_DAY('last_bal.posted_at')}, 'YYYY-MM-DD') as bank_balance_day,
                first_imp.opening_balance::float8 as bank_opening_balance, to_char(first_imp.period_start, 'YYYY-MM-DD') as bank_opening_day,
                (select max(i.created_at) from finance.statement_imports i where i.account_id = a.id) as last_import_at
           from finance.accounts a
           left join finance.statement_lines l on l.account_id = a.id
           left join lateral (
             select x.balance_after, x.posted_at from finance.statement_lines x
              where x.account_id = a.id and x.balance_after is not null
              order by x.posted_at desc, x.id desc limit 1
           ) last_bal on true
           left join lateral (
             select i.opening_balance, i.period_start from finance.statement_imports i
              where i.account_id = a.id and i.opening_balance is not null
              order by i.period_start, i.id limit 1
           ) first_imp on true
          group by a.id, last_bal.balance_after, last_bal.posted_at, first_imp.opening_balance, first_imp.period_start
          order by a.is_active desc, a.is_central desc, lower(a.name)`,
      );
      return rows;
    },

    async listLines({ accountId, status, startDate, endDate }) {
      const { rows } = await pool.query<StatementLineRow>(
        `select ${LINE_COLUMNS}, to_char(${SP_DAY('l.posted_at')}, 'YYYY-MM-DD') as date, l.has_time,
                l.balance_after::float8 as balance_after, l.status, l.action, l.transaction_id::int, l.created_transaction,
                l.counterpart_line_id::int,
                case
                  when t.transfer_id is not null then
                    case when t.transaction_type = 'out' then 'Transferência para ' else 'Transferência de ' end || coalesce(oa.name, 'outra conta')
                  else t.description
                end as result_label,
                t.category as result_category,
                so.id::int as sale_order_id,
                u.email as decided_by_email, l.decided_at
           from finance.statement_lines l
           left join finance.transactions t on t.id = l.transaction_id
           left join lateral (
             select a2.name from finance.transactions o join finance.accounts a2 on a2.id = o.account_id
              where o.transfer_id = t.transfer_id and o.id <> t.id limit 1
           ) oa on t.transfer_id is not null
           left join orders.abacatepay_payments p on t.reference_type = 'sale_payment' and p.id = t.reference_id
           left join orders.sale_orders so on so.id = p.sale_order_id
           left join sessions_hub.users u on u.id = l.decided_by
          where l.status = $2
            and ($1::bigint is null or l.account_id = $1)
            and ($3::date is null or ${SP_DAY('l.posted_at')} >= $3::date)
            and ($4::date is null or ${SP_DAY('l.posted_at')} <= $4::date)
          order by l.posted_at desc, l.id desc`,
        [accountId, status, startDate, endDate],
      );
      return rows;
    },

    async pendingLines() {
      const { rows } = await pool.query<MatchLine>(`select ${LINE_COLUMNS} from finance.statement_lines l where l.status = 'pending'`);
      return rows;
    },

    async matchData({ startDate, endDate }) {
      const [transactions, sales, expenses, card] = await Promise.all([
        pool.query<MatchTransaction>(
          `select ${TRANSACTION_COLUMNS} from finance.transactions t
            where ${SP_DAY('t.occurred_at')} between $1::date - 5 and $2::date + 5 and ${NOT_RECONCILED}`,
          [startDate, endDate],
        ),
        pool.query<MatchSale>(
          `select ${SALE_COLUMNS}
             from orders.abacatepay_payments p
             join orders.sale_orders so on so.id = p.sale_order_id
             left join contacts.clients c on c.id = so.client_id
            where ${SP_DAY('coalesce(p.paid_at, so.created_at)')} between $1::date - 5 and $2::date + 5 and ${SALE_WITHOUT_INFLOW}`,
          [startDate, endDate],
        ),
        pool.query<MatchExpense>(
          `select ${EXPENSE_COLUMNS} from finance.expenses e
            where e.due_date between $1::date - 15 and $2::date + 15 and ${EXPENSE_OPEN}`,
          [startDate, endDate],
        ),
        pool.query<{ account_id: number; since: string }>(
          `select t.account_id::int, to_char(min(${SP_DAY('t.occurred_at')}), 'YYYY-MM-DD') as since
             from finance.transactions t
             join orders.abacatepay_payments p on p.id = t.reference_id
            where t.reference_type = 'sale_payment' and p.payment_type = 'credit_card'
            group by t.account_id`,
        ),
      ]);
      return {
        transactions: transactions.rows.map((row) => ({ ...row, occurred_at: new Date(row.occurred_at).toISOString() })),
        sales: sales.rows.map((row) => ({ ...row, at: new Date(row.at).toISOString() })),
        expenses: expenses.rows,
        cardAutoSince: Object.fromEntries(card.rows.map((row) => [row.account_id, row.since])),
      };
    },

    async options(lineId, query) {
      const { rows: found } = await pool.query<MatchLine>(`select ${LINE_COLUMNS} from finance.statement_lines l where l.id = $1`, [lineId]);
      const line = found[0] ? { ...found[0], posted_at: new Date(found[0].posted_at).toISOString() } : null;
      if (!line) return { line: null, sales: [], transactions: [], expenses: [], lines: [] };
      const amount = Math.abs(line.amount);
      const type = line.amount > 0 ? 'in' : 'out';
      const text = query?.trim() || null;
      const orderId = text && /^#?\d+$/.test(text) ? Number(text.replace('#', '')) : null;
      const [sales, transactions, expenses, lines] = await Promise.all([
        type === 'in'
          ? pool.query<MatchSale>(
              `select ${SALE_COLUMNS}
                 from orders.abacatepay_payments p
                 join orders.sale_orders so on so.id = p.sale_order_id
                 left join contacts.clients c on c.id = so.client_id
                where ${SALE_WITHOUT_INFLOW}
                  and case
                        when $2::bigint is not null then so.id = $2
                        when $3::text is not null then c.full_name ilike '%' || $3 || '%' and abs(${SP_DAY('coalesce(p.paid_at, so.created_at)')} - ${SP_DAY('$4::timestamptz')}) <= 60
                        else abs(so.total_amount - $1) < 0.005 and abs(${SP_DAY('coalesce(p.paid_at, so.created_at)')} - ${SP_DAY('$4::timestamptz')}) <= 15
                      end
                order by abs(extract(epoch from coalesce(p.paid_at, so.created_at) - $4::timestamptz)) limit 20`,
              [amount, orderId, text, line.posted_at],
            )
          : Promise.resolve({ rows: [] as MatchSale[] }),
        pool.query<MatchTransaction>(
          `select ${TRANSACTION_COLUMNS} from finance.transactions t
            where t.account_id = $1 and t.transaction_type = $2 and abs(t.amount - $3) < 0.005 and ${NOT_RECONCILED}
              and abs(${SP_DAY('t.occurred_at')} - ${SP_DAY('$4::timestamptz')}) <= 15
            order by abs(extract(epoch from t.occurred_at - $4::timestamptz)) limit 20`,
          [line.account_id, type, amount, line.posted_at],
        ),
        type === 'out'
          ? pool.query<MatchExpense>(
              `select ${EXPENSE_COLUMNS} from finance.expenses e
                where ${EXPENSE_OPEN}
                  and case when $2::text is not null
                           then (e.description ilike '%' || $2 || '%' or e.counterparty ilike '%' || $2 || '%')
                           else e.due_date between ${SP_DAY('$3::timestamptz')} - 45 and ${SP_DAY('$3::timestamptz')} + 45 end
                order by abs(e.amount - $1), e.due_date limit 20`,
              [amount, text, line.posted_at],
            )
          : Promise.resolve({ rows: [] as MatchExpense[] }),
        pool.query<MatchLine>(
          `select ${LINE_COLUMNS} from finance.statement_lines l
            where l.status = 'pending' and l.account_id <> $1 and abs(l.amount + $2) < 0.005
              and abs(${SP_DAY('l.posted_at')} - ${SP_DAY('$3::timestamptz')}) <= 7
            order by abs(extract(epoch from l.posted_at - $3::timestamptz)) limit 10`,
          [line.account_id, line.amount, line.posted_at],
        ),
      ]);
      const iso = <T extends Record<string, unknown>>(rows: T[], key: keyof T) => rows.map((row) => ({ ...row, [key]: new Date(row[key] as string).toISOString() }));
      return {
        line,
        sales: iso(sales.rows as unknown as Record<string, unknown>[], 'at') as unknown as MatchSale[],
        transactions: iso(transactions.rows as unknown as Record<string, unknown>[], 'occurred_at') as unknown as MatchTransaction[],
        expenses: expenses.rows,
        lines: iso(lines.rows as unknown as Record<string, unknown>[], 'posted_at') as unknown as MatchLine[],
      };
    },

    async apply(item, userId) {
      try {
        await inTransaction((db) => applyIn(db, item, userId));
        return { ok: true };
      } catch (error) {
        if (error instanceof Refused) return { ok: false, message: error.message };
        throw error;
      }
    },

    async undo(lineId, userId) {
      try {
        await inTransaction(async (db) => {
          const { rows } = await db.query<{ status: LineStatus; transaction_id: number | null; created_transaction: boolean; counterpart_line_id: number | null; action: string | null }>(
            `select status, transaction_id::int, created_transaction, counterpart_line_id::int, action from finance.statement_lines where id = $1 for update`,
            [lineId],
          );
          const line = rows[0];
          if (!line) throw new Refused('Linha do extrato não encontrada.');
          if (line.status === 'pending') throw new Refused('Esta linha já está pendente.');
          const ids = [lineId, ...(line.action === 'transfer' && line.counterpart_line_id ? [line.counterpart_line_id] : [])];
          await db.query(
            `${AUDIT} select $1::uuid, 'accounts', 'delete', 'statement_line', l.id::text, to_jsonb(l)
               from finance.statement_lines l where l.id = any($2::bigint[])`,
            [userId, ids],
          );
          // A movimentação criada pela conciliação sai do livro-caixa (o gatilho devolve a linha para pendente).
          if (line.created_transaction && line.transaction_id) {
            const { rows: removed } = await db.query(
              `with removed as (
                 delete from finance.transactions
                  where id in (select transaction_id from finance.statement_lines where id = any($2::bigint[]) and created_transaction)
                 returning *
               )
               ${AUDIT} select $1::uuid, 'accounts', 'delete', 'transaction', id::text, to_jsonb(removed) from removed
               returning entity_id`,
              [userId, ids],
            );
            if (!removed.length) throw new Refused('A movimentação desta linha não foi encontrada.');
          }
          await db.query(
            `update finance.statement_lines
                set status = 'pending', action = null, transaction_id = null, created_transaction = false,
                    counterpart_line_id = null, decided_by = null, decided_at = null
              where id = any($1::bigint[])`,
            [ids],
          );
        });
        return { ok: true };
      } catch (error) {
        if (error instanceof Refused) return { ok: false, message: error.message };
        throw error;
      }
    },
  };
}
