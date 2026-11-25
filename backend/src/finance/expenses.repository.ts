import type { Pool } from 'pg';
import {
  addMonths,
  lastSeq,
  pendingOccurrences,
  type BudgetRaw,
  type ExpenseCategory,
  type RecurrenceKind,
  type RecurrenceSchedule,
} from './expenses.js';

// Despesas, recorrências, anexos e orçamento (RN-40 a RN-48, RN-90 a RN-92). Pagamento de despesa é
// uma saída em finance.transactions (reference_type 'expense'); o pago é a soma dessas saídas.

const SP_DAY = (column: string) => `(${column} at time zone 'America/Sao_Paulo')::date`;
const AT_NOON = (param: string) => `((${param}::date + time '12:00') at time zone 'America/Sao_Paulo')`;
const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';
const PAID = `coalesce((select sum(t.amount) from finance.transactions t
                         where t.reference_type = 'expense' and t.reference_id = e.id), 0)`;
/** Vencimento no mês da competência: dia 31 em fevereiro cai no último dia. */
const DUE_IN_MONTH = (month: string, day: string) =>
  `(${month} + make_interval(days => least(${day}::int, extract(day from (${month} + interval '1 month - 1 day'))::int) - 1))::date`;

export interface ExpenseRow {
  /** expense = lançada aqui; partner = pagamento em dinheiro a parceiro (RN-47), só leitura. */
  source: 'expense' | 'partner';
  id: number;
  description: string;
  category: ExpenseCategory;
  /** Categoria cadastrada (Parâmetros), dentro do grupo em category. */
  subcategory_id: number | null;
  amount: number;
  /** "2026-11" */
  competence_month: string;
  due_date: string;
  counterparty: string | null;
  account_id: number | null;
  account_name: string | null;
  cost_type: 'fixed' | 'variable';
  is_acquisition_cost: boolean;
  notes: string | null;
  recurrence_id: number | null;
  recurrence_seq: number | null;
  recurrence_kind: RecurrenceKind | null;
  /** Parcelada: total de parcelas. */
  recurrence_total: number | null;
  is_estimate: boolean;
  paid_amount: number;
  last_paid_on: string | null;
  attachments_count: number;
  partner_id: number | null;
  created_by_email: string | null;
  /** Saída gerada pelo pagamento de uma compra (RN-50): só se altera pela compra. */
  purchase_order_id: number | null;
}

export interface ExpensePayment {
  transaction_id: number;
  date: string;
  amount: number;
  account_id: number;
  account_name: string;
  user_email: string | null;
}

export interface ExpenseAttachmentInfo {
  id: number;
  file_name: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
  user_email: string | null;
}

export interface ExpenseDetail {
  expense: ExpenseRow;
  payments: ExpensePayment[];
  attachments: ExpenseAttachmentInfo[];
}

export interface ExpenseInput {
  description: string;
  category: ExpenseCategory;
  subcategory_id: number | null;
  amount: number;
  competence_month: string;
  due_date: string;
  counterparty: string | null;
  account_id: number | null;
  cost_type: 'fixed' | 'variable';
  is_acquisition_cost: boolean;
  notes: string | null;
}

export interface PaymentInput {
  expense_id: number;
  account_id: number;
  amount: number;
  date: string;
}

export interface RecurrenceInput {
  description: string;
  category: ExpenseCategory;
  subcategory_id: number | null;
  kind: RecurrenceKind;
  amount: number;
  due_day: number;
  interval_months: number;
  start_month: string;
  installments: number | null;
  end_month: string | null;
  counterparty: string | null;
  account_id: number | null;
  cost_type: 'fixed' | 'variable';
  is_acquisition_cost: boolean;
  notes: string | null;
}

export interface RecurrenceRow extends RecurrenceInput {
  id: number;
  is_active: boolean;
  account_name: string | null;
  /** Lançamentos ainda não pagos (inclui vencidos). */
  open_count: number;
  paid_count: number;
  next_due_date: string | null;
}

export interface PaymentAccount {
  id: number;
  name: string;
  is_active: boolean;
  is_central: boolean;
  opening_date: string;
}

export interface ExpenseCategoryRow {
  id: number;
  name: string;
  group_key: ExpenseCategory;
  is_active: boolean;
  /** Despesas e recorrências que usam a categoria. */
  usage_count: number;
}

export interface BudgetData {
  rows: BudgetRaw[];
  /** Orçado do mês anterior por categoria (para copiar). */
  previous: Partial<Record<ExpenseCategory, number>>;
}

export interface ExpensesRepository {
  /** Gera os lançamentos que faltam das recorrências ativas; devolve quantos criou. */
  ensureRecurrences(currentMonth: string): Promise<number>;
  listExpenses(range: { startDate: string; endDate: string; today: string }): Promise<ExpenseRow[]>;
  getExpense(id: number): Promise<ExpenseDetail | null>;
  createExpense(input: ExpenseInput, userId: string): Promise<number>;
  /** below_paid: valor menor que o já pago. */
  updateExpense(id: number, input: ExpenseInput, userId: string): Promise<'updated' | 'not_found' | 'below_paid' | 'from_purchase'>;
  deleteExpense(id: number, userId: string): Promise<'deleted' | 'not_found' | 'has_payments' | 'from_purchase'>;
  payExpense(input: PaymentInput, userId: string): Promise<number>;
  undoPayment(transactionId: number, userId: string): Promise<'deleted' | 'not_found' | 'from_purchase'>;
  addAttachment(input: { expense_id: number; file_name: string; content_type: string; content: Buffer }, userId: string): Promise<number>;
  countAttachments(expenseId: number): Promise<number>;
  getAttachment(id: number): Promise<{ file_name: string; content_type: string; content: Buffer } | null>;
  deleteAttachment(id: number, userId: string): Promise<boolean>;
  listRecurrences(today: string): Promise<RecurrenceRow[]>;
  createRecurrence(input: RecurrenceInput, userId: string): Promise<number>;
  /** below_paid: o novo fim corta parcelas já pagas. */
  updateRecurrence(id: number, input: RecurrenceInput, userId: string, today: string): Promise<'updated' | 'not_found' | 'below_paid'>;
  /** Encerra e remove os lançamentos futuros ainda não pagos; devolve quantos removeu, ou null se não existe. */
  endRecurrence(id: number, userId: string, today: string): Promise<number | null>;
  paymentAccounts(): Promise<PaymentAccount[]>;
  budget(month: string, today: string): Promise<BudgetData>;
  saveBudget(month: string, items: Array<{ category: ExpenseCategory; amount: number | null }>, userId: string): Promise<void>;
  overdueSummary(today: string): Promise<{ count: number; total: number }>;
  listCategories(): Promise<ExpenseCategoryRow[]>;
  /** duplicate: já existe categoria com o nome; in_use: o grupo não muda com a categoria em uso. */
  createCategory(input: { name: string; group_key: ExpenseCategory }, userId: string): Promise<{ id: number } | 'duplicate'>;
  updateCategory(
    id: number,
    input: { name: string; group_key: ExpenseCategory; is_active: boolean },
    userId: string,
  ): Promise<'updated' | 'not_found' | 'duplicate' | 'in_use'>;
  /** in_use: tem despesa ou recorrência; para essas, só desativar. */
  deleteCategory(id: number, userId: string): Promise<'deleted' | 'not_found' | 'in_use'>;
}

const EXPENSE_SELECT = `
  select 'expense' as source, e.id::int, e.description, e.category, e.subcategory_id::int, e.amount::float8 as amount,
         to_char(e.competence_month, 'YYYY-MM') as competence_month, to_char(e.due_date, 'YYYY-MM-DD') as due_date,
         e.counterparty, e.account_id::int, a.name as account_name, e.cost_type, e.is_acquisition_cost, e.notes,
         e.recurrence_id::int, e.recurrence_seq, r.kind as recurrence_kind, r.installments::int as recurrence_total,
         e.is_estimate, p.paid::float8 as paid_amount, to_char(p.last_paid, 'YYYY-MM-DD') as last_paid_on,
         (select count(*)::int from finance.expense_attachments x where x.expense_id = e.id) as attachments_count,
         null::int as partner_id, u.email as created_by_email, e.purchase_order_id::int
    from finance.expenses e
    left join finance.accounts a on a.id = e.account_id
    left join finance.expense_recurrences r on r.id = e.recurrence_id
    left join sessions_hub.users u on u.id = e.created_by
    left join lateral (
      select coalesce(sum(t.amount), 0) as paid, max(${SP_DAY('t.occurred_at')}) as last_paid
        from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id
    ) p on true`;

const RECURRENCE_COLUMNS = `r.id::int, r.description, r.category, r.subcategory_id::int, r.kind, r.amount::float8 as amount, r.due_day::int,
  r.interval_months::int, to_char(r.start_month, 'YYYY-MM') as start_month, r.installments::int,
  to_char(r.end_month, 'YYYY-MM') as end_month, r.counterparty, r.account_id::int, r.cost_type,
  r.is_acquisition_cost, r.notes, r.is_active`;

const monthDate = (month: string | null) => (month ? `${month}-01` : null);

export function createPgExpensesRepository(db: Pick<Pool, 'query'>): ExpensesRepository {
  /** Lançamentos da recorrência ainda não pagos e sem nenhuma baixa. */
  const UNPAID = `not exists (select 1 from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id)`;

  return {
    async ensureRecurrences(currentMonth) {
      const { rows } = await db.query<RecurrenceSchedule & { id: number; generated_through: number }>(
        `select id::int, kind, to_char(start_month, 'YYYY-MM') as start_month, interval_months::int, due_day::int,
                installments::int, to_char(end_month, 'YYYY-MM') as end_month, generated_through
           from finance.expense_recurrences where is_active`,
      );
      let created = 0;
      for (const recurrence of rows) {
        const pending = pendingOccurrences(recurrence, recurrence.generated_through, currentMonth);
        if (!pending.length) continue;
        const { rowCount } = await db.query(
          `insert into finance.expenses (description, category, subcategory_id, amount, competence_month, due_date, counterparty, account_id,
                                         cost_type, is_acquisition_cost, notes, recurrence_id, recurrence_seq, is_estimate, created_by)
           select r.description, r.category, r.subcategory_id, r.amount, (x.month || '-01')::date, x.due_date, r.counterparty, r.account_id,
                  r.cost_type, r.is_acquisition_cost, r.notes, r.id, x.seq, r.kind = 'variable', r.created_by
             from finance.expense_recurrences r,
                  jsonb_to_recordset($2::jsonb) as x(seq int, month text, due_date date)
            where r.id = $1
           on conflict (recurrence_id, recurrence_seq) do nothing`,
          [recurrence.id, JSON.stringify(pending)],
        );
        created += rowCount ?? 0;
        await db.query(
          'update finance.expense_recurrences set generated_through = greatest(generated_through, $2) where id = $1',
          [recurrence.id, pending[pending.length - 1].seq],
        );
      }
      return created;
    },

    async listExpenses({ startDate, endDate, today }) {
      // Vencimento no período, vencidas em aberto (de qualquer data) e pagas no período.
      const { rows } = await db.query<ExpenseRow>(
        `select * from (${EXPENSE_SELECT}) x
          where x.due_date::date between $1::date and $2::date
             or (x.paid_amount < x.amount and x.due_date::date < $3::date)
             or (x.last_paid_on::date between $1::date and $2::date)
         union all
         select 'partner', pp.id::int,
                case when pp.payment_type = 'product' then 'Permuta em produtos a ' else 'Pagamento a ' end || coalesce(ath.name, 'parceiro'),
                'marketing', null, pp.amount::float8,
                to_char(${SP_DAY('pp.created_at')}, 'YYYY-MM'), to_char(${SP_DAY('pp.created_at')}, 'YYYY-MM-DD'),
                ath.name, pp.cash_account_id::int, a.name, 'variable', true, pp.notes,
                null, null, null, null, false, pp.amount::float8, to_char(${SP_DAY('pp.created_at')}, 'YYYY-MM-DD'),
                0, pp.partner_id::int, null, null
           from contacts.partner_payments pp
           left join contacts.athletes ath on ath.id = pp.partner_id
           left join finance.accounts a on a.id = pp.cash_account_id
          -- Dinheiro e produtos dados em permuta (custo dos produtos), como na DRE.
          where pp.payment_type in ('cash', 'product') and pp.status = 'completed'
            and ${SP_DAY('pp.created_at')} between $1::date and $2::date
          order by due_date, id`,
        [startDate, endDate, today],
      );
      return rows;
    },

    async getExpense(id) {
      const { rows } = await db.query<ExpenseRow>(`${EXPENSE_SELECT} where e.id = $1`, [id]);
      if (!rows[0]) return null;
      const [{ rows: payments }, { rows: attachments }] = await Promise.all([
        db.query<ExpensePayment>(
          `select t.id::int as transaction_id, to_char(${SP_DAY('t.occurred_at')}, 'YYYY-MM-DD') as date,
                  t.amount::float8 as amount, t.account_id::int, a.name as account_name, u.email as user_email
             from finance.transactions t
             join finance.accounts a on a.id = t.account_id
             left join sessions_hub.users u on u.id = t.user_id
            where t.reference_type = 'expense' and t.reference_id = $1
            order by t.occurred_at, t.id`,
          [id],
        ),
        db.query<ExpenseAttachmentInfo>(
          `select x.id::int, x.file_name, x.content_type, x.size_bytes, x.created_at, u.email as user_email
             from finance.expense_attachments x
             left join sessions_hub.users u on u.id = x.created_by
            where x.expense_id = $1 order by x.id`,
          [id],
        ),
      ]);
      return { expense: rows[0], payments, attachments };
    },

    async createExpense(input, userId) {
      const { rows } = await db.query<{ id: number }>(
        `with created as (
           insert into finance.expenses (description, category, amount, competence_month, due_date, counterparty, account_id,
                                         cost_type, is_acquisition_cost, notes, subcategory_id, created_by, updated_by)
           values ($2, $3, $4, $5::date, $6::date, $7, $8, $9, $10, $11, $12, $1::uuid, $1::uuid)
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'create', 'expense', id::text, to_jsonb(created) from created
         )
         select id::int from created`,
        [userId, input.description, input.category, input.amount, monthDate(input.competence_month), input.due_date,
         input.counterparty, input.account_id, input.cost_type, input.is_acquisition_cost, input.notes, input.subcategory_id],
      );
      return rows[0].id;
    },

    async updateExpense(id, input, userId) {
      const { rows: found } = await db.query<{ paid: number; purchase_order_id: number | null }>(
        `select ${PAID}::float8 as paid, e.purchase_order_id::int from finance.expenses e where e.id = $1`,
        [id],
      );
      if (!found[0]) return 'not_found';
      if (found[0].purchase_order_id) return 'from_purchase';
      if (Math.round(input.amount * 100) < Math.round(found[0].paid * 100)) return 'below_paid';
      await db.query(
        `with before as (
           select * from finance.expenses where id = $2
         ), updated as (
           update finance.expenses
              set description = $3, category = $4, amount = $5, competence_month = $6::date, due_date = $7::date,
                  counterparty = $8, account_id = $9, cost_type = $10, is_acquisition_cost = $11, notes = $12, subcategory_id = $13,
                  is_estimate = false, is_custom = recurrence_id is not null, updated_by = $1::uuid, updated_at = now()
            where id = $2
           returning *
         )
         ${AUDIT} select $1::uuid, 'expenses', 'edit', 'expense', u.id::text,
                jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', to_jsonb(u))
           from updated u`,
        [userId, id, input.description, input.category, input.amount, monthDate(input.competence_month), input.due_date,
         input.counterparty, input.account_id, input.cost_type, input.is_acquisition_cost, input.notes, input.subcategory_id],
      );
      return 'updated';
    },

    async deleteExpense(id, userId) {
      const { rows: found } = await db.query<{ paid: number; purchase_order_id: number | null }>(
        `select ${PAID}::float8 as paid, e.purchase_order_id::int from finance.expenses e where e.id = $1`,
        [id],
      );
      if (!found[0]) return 'not_found';
      if (found[0].purchase_order_id) return 'from_purchase';
      if (found[0].paid > 0) return 'has_payments';
      // Cópia na auditoria (os anexos saem junto; fica só o nome deles).
      await db.query(
        `with removed as (
           delete from finance.expenses where id = $2 returning *
         )
         ${AUDIT} select $1::uuid, 'expenses', 'delete', 'expense', r.id::text,
                to_jsonb(r) || jsonb_build_object('attachments',
                  (select coalesce(jsonb_agg(x.file_name), '[]'::jsonb) from finance.expense_attachments x where x.expense_id = r.id))
           from removed r`,
        [userId, id],
      );
      return 'deleted';
    },

    async payExpense(input, userId) {
      const { rows } = await db.query<{ id: number }>(
        `with created as (
           insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, user_id, occurred_at)
           select $2, 'out', $3, 'expense', e.description, 'expense', e.id, $1::uuid, ${AT_NOON('$5')}
             from finance.expenses e where e.id = $4
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'create', 'expense_payment', id::text, to_jsonb(created) from created
         )
         select id::int from created`,
        [userId, input.account_id, input.amount, input.expense_id, input.date],
      );
      return rows[0].id;
    },

    async undoPayment(transactionId, userId) {
      const { rows: owner } = await db.query<{ purchase_order_id: number | null }>(
        `select e.purchase_order_id::int from finance.transactions t
           join finance.expenses e on e.id = t.reference_id
          where t.id = $1 and t.reference_type = 'expense'`,
        [transactionId],
      );
      if (owner[0]?.purchase_order_id) return 'from_purchase';
      const { rows } = await db.query(
        `with removed as (
           delete from finance.transactions where id = $2 and reference_type = 'expense' returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'delete', 'expense_payment', id::text, to_jsonb(removed) from removed
         )
         select id from removed`,
        [userId, transactionId],
      );
      return rows.length ? 'deleted' : 'not_found';
    },

    async addAttachment({ expense_id, file_name, content_type, content }, userId) {
      const { rows } = await db.query<{ id: number }>(
        `with created as (
           insert into finance.expense_attachments (expense_id, file_name, content_type, size_bytes, content, created_by)
           values ($2, $3, $4, $5, $6, $1::uuid)
           returning id, expense_id, file_name, content_type, size_bytes
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'create', 'expense_attachment', id::text, to_jsonb(created) from created
         )
         select id::int from created`,
        [userId, expense_id, file_name, content_type, content.length, content],
      );
      return rows[0].id;
    },

    async countAttachments(expenseId) {
      const { rows } = await db.query<{ total: number }>(
        'select count(*)::int as total from finance.expense_attachments where expense_id = $1',
        [expenseId],
      );
      return rows[0].total;
    },

    async getAttachment(id) {
      const { rows } = await db.query<{ file_name: string; content_type: string; content: Buffer }>(
        'select file_name, content_type, content from finance.expense_attachments where id = $1',
        [id],
      );
      return rows[0] ?? null;
    },

    async deleteAttachment(id, userId) {
      const { rows } = await db.query(
        `with removed as (
           delete from finance.expense_attachments where id = $2
           returning id, expense_id, file_name, content_type, size_bytes
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'delete', 'expense_attachment', id::text, to_jsonb(removed) from removed
         )
         select id from removed`,
        [userId, id],
      );
      return rows.length > 0;
    },

    async listRecurrences(today) {
      const { rows } = await db.query<RecurrenceRow>(
        `select ${RECURRENCE_COLUMNS}, a.name as account_name,
                count(e.id) filter (where e.id is not null and coalesce(p.paid, 0) < e.amount)::int as open_count,
                count(e.id) filter (where coalesce(p.paid, 0) >= e.amount)::int as paid_count,
                to_char(min(e.due_date) filter (where coalesce(p.paid, 0) < e.amount and e.due_date >= $1::date), 'YYYY-MM-DD') as next_due_date
           from finance.expense_recurrences r
           left join finance.accounts a on a.id = r.account_id
           left join finance.expenses e on e.recurrence_id = r.id
           left join lateral (
             select sum(t.amount) as paid from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id
           ) p on true
          group by r.id, a.name
          order by r.is_active desc, lower(r.description)`,
        [today],
      );
      return rows;
    },

    async createRecurrence(input, userId) {
      const { rows } = await db.query<{ id: number }>(
        `with created as (
           insert into finance.expense_recurrences (description, category, kind, amount, due_day, interval_months, start_month,
                                                    installments, end_month, counterparty, account_id, cost_type,
                                                    is_acquisition_cost, notes, subcategory_id, created_by, updated_by)
           values ($2, $3, $4, $5, $6, $7, $8::date, $9, $10::date, $11, $12, $13, $14, $15, $16, $1::uuid, $1::uuid)
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'create', 'expense_recurrence', id::text, to_jsonb(created) from created
         )
         select id::int from created`,
        [userId, input.description, input.category, input.kind, input.amount, input.due_day, input.interval_months,
         monthDate(input.start_month), input.installments, monthDate(input.end_month), input.counterparty, input.account_id,
         input.cost_type, input.is_acquisition_cost, input.notes, input.subcategory_id],
      );
      return rows[0].id;
    },

    async updateRecurrence(id, input, userId, today) {
      const { rows: found } = await db.query<RecurrenceSchedule & { max_paid_seq: number | null }>(
        `select r.kind, to_char(r.start_month, 'YYYY-MM') as start_month, r.interval_months::int, r.due_day::int,
                r.installments::int, to_char(r.end_month, 'YYYY-MM') as end_month,
                (select max(e.recurrence_seq) from finance.expenses e
                  where e.recurrence_id = r.id and not (${UNPAID})) as max_paid_seq
           from finance.expense_recurrences r where r.id = $1`,
        [id],
      );
      const current = found[0];
      if (!current) return 'not_found';
      // Formato, início e intervalo não mudam depois de criada (para isso: encerrar e cadastrar outra).
      const schedule: RecurrenceSchedule = {
        ...current,
        installments: current.kind === 'installments' ? input.installments : null,
        end_month: current.kind === 'installments' ? null : input.end_month,
      };
      const last = lastSeq(schedule);
      if (last !== null && current.max_paid_seq !== null && last < current.max_paid_seq) return 'below_paid';

      await db.query(
        `with before as (
           select * from finance.expense_recurrences where id = $2
         ), updated as (
           update finance.expense_recurrences
              set description = $3, category = $4, amount = $5, due_day = $6, installments = $7, end_month = $8::date,
                  counterparty = $9, account_id = $10, cost_type = $11, is_acquisition_cost = $12, notes = $13, subcategory_id = $15,
                  generated_through = case when $14::int is null then generated_through else least(generated_through, $14::int) end,
                  updated_by = $1::uuid, updated_at = now()
            where id = $2
           returning *
         )
         ${AUDIT} select $1::uuid, 'expenses', 'edit', 'expense_recurrence', u.id::text,
                jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', to_jsonb(u))
           from updated u`,
        [userId, id, input.description, input.category, input.amount, input.due_day, schedule.installments,
         monthDate(schedule.end_month), input.counterparty, input.account_id, input.cost_type, input.is_acquisition_cost,
         input.notes, last, input.subcategory_id],
      );

      // Novo fim antes do antigo: saem as parcelas que sobraram (nenhuma delas tem baixa).
      if (last !== null) {
        await db.query(
          `with removed as (
             delete from finance.expenses e where e.recurrence_id = $2 and e.recurrence_seq > $3 and ${UNPAID} returning *
           )
           ${AUDIT} select $1::uuid, 'expenses', 'delete', 'expense', r.id::text, to_jsonb(r) || '{"reason":"recurrence_end"}'::jsonb
             from removed r`,
          [userId, id, last],
        );
      }

      // RN-46: só os lançamentos futuros sem baixa e não editados à mão.
      await db.query(
        `update finance.expenses e
            set description = r.description, category = r.category, subcategory_id = r.subcategory_id, amount = r.amount,
                due_date = ${DUE_IN_MONTH('e.competence_month', 'r.due_day')},
                counterparty = r.counterparty, account_id = r.account_id, cost_type = r.cost_type,
                is_acquisition_cost = r.is_acquisition_cost, notes = r.notes, is_estimate = r.kind = 'variable',
                updated_by = $1::uuid, updated_at = now()
           from finance.expense_recurrences r
          where r.id = $2 and e.recurrence_id = r.id and not e.is_custom
            and e.due_date >= $3::date and ${UNPAID}`,
        [userId, id, today],
      );
      return 'updated';
    },

    async endRecurrence(id, userId, today) {
      const { rows } = await db.query<{ removed: number }>(
        `with ended as (
           update finance.expense_recurrences set is_active = false, updated_by = $1::uuid, updated_at = now()
            where id = $2 returning id
         ), removed as (
           delete from finance.expenses e
            where e.recurrence_id in (select id from ended) and e.due_date >= $3::date and ${UNPAID}
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'expenses', 'edit', 'expense_recurrence', id::text,
                  jsonb_build_object('ended', true, 'removed', (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from removed r))
             from ended
         )
         select (select count(*)::int from removed) as removed from ended`,
        [userId, id, today],
      );
      return rows[0]?.removed ?? null;
    },

    async paymentAccounts() {
      const { rows } = await db.query<PaymentAccount>(
        `select id::int, name, is_active, is_central, to_char(opening_date, 'YYYY-MM-DD') as opening_date
           from finance.accounts order by is_active desc, is_central desc, lower(name)`,
      );
      return rows;
    },

    async budget(month, today) {
      const start = `${month}-01`;
      const [{ rows }, { rows: previous }] = await Promise.all([
        db.query<BudgetRaw>(
          `with spent as (
             select x.category,
                    sum(x.amount) filter (where x.due_date <= $2::date or x.paid > 0) as realized,
                    sum(x.amount) filter (where x.due_date > $2::date and x.paid = 0) as committed
               from (select e.category, e.amount, e.due_date, ${PAID} as paid
                       from finance.expenses e where e.competence_month = $1::date) x
              group by x.category
             union all
             -- RN-47: pagamento em dinheiro a parceiro é Marketing (custo de aquisição).
             select 'marketing', sum(pp.amount), 0
               from contacts.partner_payments pp
              where pp.payment_type = 'cash' and pp.status = 'completed'
                and ${SP_DAY('pp.created_at')} between $1::date and ($1::date + interval '1 month - 1 day')::date
           ), by_category as (
             select category, sum(coalesce(realized, 0)) as realized, sum(coalesce(committed, 0)) as committed
               from spent group by category
           )
           select coalesce(b.category, s.category) as category, b.amount::float8 as budgeted,
                  coalesce(s.realized, 0)::float8 as realized, coalesce(s.committed, 0)::float8 as committed
             from (select * from finance.budgets where month = $1::date) b
             full join by_category s on s.category = b.category`,
          [start, today],
        ),
        db.query<{ category: ExpenseCategory; amount: number }>(
          'select category, amount::float8 as amount from finance.budgets where month = $1::date',
          [`${addMonths(month, -1)}-01`],
        ),
      ]);
      return { rows, previous: Object.fromEntries(previous.map((row) => [row.category, row.amount])) };
    },

    async saveBudget(month, items, userId) {
      const start = `${month}-01`;
      await db.query(
        `with input as (
           select x.category, x.amount from jsonb_to_recordset($3::jsonb) as x(category text, amount numeric)
         ), before as (
           select coalesce(jsonb_object_agg(category, amount), '{}'::jsonb) as v from finance.budgets where month = $2::date
         ), removed as (
           delete from finance.budgets b using input i
            where b.month = $2::date and b.category = i.category and i.amount is null
         ), saved as (
           insert into finance.budgets (month, category, amount, updated_by, updated_at)
           select $2::date, category, amount, $1::uuid, now() from input where amount is not null
           on conflict (month, category) do update
             set amount = excluded.amount, updated_by = excluded.updated_by, updated_at = now()
         )
         ${AUDIT} select $1::uuid, 'budget', 'edit', 'budget', $4,
                jsonb_build_object('before', (select v from before),
                                   'after', (select jsonb_object_agg(category, amount) from input))`,
        [userId, start, JSON.stringify(items), month],
      );
    },

    async overdueSummary(today) {
      const { rows } = await db.query<{ count: number; total: number }>(
        `select count(*)::int as count, coalesce(sum(e.amount - ${PAID}), 0)::float8 as total
           from finance.expenses e
          where e.due_date < $1::date and ${PAID} < e.amount`,
        [today],
      );
      return rows[0];
    },

    async listCategories() {
      const { rows } = await db.query<ExpenseCategoryRow>(
        `select c.id::int, c.name, c.group_key, c.is_active,
                ((select count(*) from finance.expenses e where e.subcategory_id = c.id)
                 + (select count(*) from finance.expense_recurrences r where r.subcategory_id = c.id))::int as usage_count
           from finance.expense_categories c
          order by c.is_active desc, lower(c.name)`,
      );
      return rows;
    },

    async createCategory(input, userId) {
      const { rows: same } = await db.query(
        'select 1 from finance.expense_categories where lower(btrim(name)) = lower(btrim($1))',
        [input.name],
      );
      if (same.length) return 'duplicate';
      try {
        const { rows } = await db.query<{ id: number }>(
          `with created as (
             insert into finance.expense_categories (name, group_key, created_by, updated_by)
             values (btrim($2), $3, $1::uuid, $1::uuid)
             returning *
           ), logged as (
             ${AUDIT} select $1::uuid, 'expense_categories', 'create', 'expense_category', id::text, to_jsonb(created) from created
           )
           select id::int from created`,
          [userId, input.name, input.group_key],
        );
        return { id: rows[0].id };
      } catch (error) {
        if ((error as { code?: string }).code === '23505') return 'duplicate';
        throw error;
      }
    },

    async updateCategory(id, input, userId) {
      const { rows: found } = await db.query<{ group_key: ExpenseCategory; usage: number }>(
        `select c.group_key,
                ((select count(*) from finance.expenses e where e.subcategory_id = c.id)
                 + (select count(*) from finance.expense_recurrences r where r.subcategory_id = c.id))::int as usage
           from finance.expense_categories c where c.id = $1`,
        [id],
      );
      if (!found[0]) return 'not_found';
      // O grupo define onde a despesa cai na DRE: mudar com despesas lançadas reescreveria o resultado.
      if (found[0].group_key !== input.group_key && found[0].usage > 0) return 'in_use';
      const { rows: same } = await db.query(
        'select 1 from finance.expense_categories where lower(btrim(name)) = lower(btrim($1)) and id <> $2',
        [input.name, id],
      );
      if (same.length) return 'duplicate';
      try {
        await db.query(
          `with before as (
             select * from finance.expense_categories where id = $2
           ), updated as (
             update finance.expense_categories
                set name = btrim($3), group_key = $4, is_active = $5, updated_by = $1::uuid, updated_at = now()
              where id = $2
             returning *
           )
           ${AUDIT} select $1::uuid, 'expense_categories', 'edit', 'expense_category', u.id::text,
                  jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', to_jsonb(u))
             from updated u`,
          [userId, id, input.name, input.group_key, input.is_active],
        );
        return 'updated';
      } catch (error) {
        if ((error as { code?: string }).code === '23505') return 'duplicate';
        throw error;
      }
    },

    async deleteCategory(id, userId) {
      const { rows: found } = await db.query<{ usage: number }>(
        `select ((select count(*) from finance.expenses e where e.subcategory_id = c.id)
                 + (select count(*) from finance.expense_recurrences r where r.subcategory_id = c.id))::int as usage
           from finance.expense_categories c where c.id = $1`,
        [id],
      );
      if (!found[0]) return 'not_found';
      if (found[0].usage > 0) return 'in_use';
      await db.query(
        `with removed as (
           delete from finance.expense_categories where id = $2 returning *
         )
         ${AUDIT} select $1::uuid, 'expense_categories', 'delete', 'expense_category', r.id::text, to_jsonb(r) from removed r`,
        [userId, id],
      );
      return 'deleted';
    },
  };
}
