import type { Pool } from 'pg';
import type { CashAccount, CashFlowRow, MonthlyNet, ProjectionMonthInput } from './cash.js';
import type { ProfitItem, ProfitOrder } from './profitability.js';

// Leituras do caixa, metas, projeção, rentabilidade e exportação contábil (RN-80 a RN-121).

const DAY = `(t.occurred_at at time zone 'America/Sao_Paulo')::date`;
const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';

/** Classifica cada lançamento do caixa no tipo de entrada ou saída do RN-80. */
const FLOW_KIND = `
  case
    when t.transfer_id is not null then case when t.transaction_type = 'in' then 'transfer_in' else 'transfer_out' end
    when t.transaction_type = 'in' then
      case t.reference_type when 'sale_payment' then 'sales' when 'receivable' then 'receivables' else 'other_in' end
    when t.reference_type = 'expense' then
      case e.category when 'inventory' then 'purchases' when 'taxes' then 'taxes' when 'financial' then 'financial'
                      when 'owner_withdrawal' then 'withdrawals' else 'expenses' end
    when t.reference_type = 'partner_payment' then 'expenses'
    when t.reference_type = 'sale_refund' then 'refunds'
    else 'other_out'
  end`;

export interface FinanceGoals {
  gross_margin_min: number | null;
  ebitda_margin_min: number | null;
  cash_min: number | null;
  runway_min_months: number | null;
  cac_max: number | null;
  mer_min: number | null;
}

export interface ProjectionSettings {
  pessimistic_pct: number;
  base_pct: number;
  optimistic_pct: number;
}

export interface OpenReceivable {
  sale_order_id: number;
  client_name: string | null;
  due_date: string;
  open_amount: number;
}

export interface OpenExpense {
  id: number;
  description: string;
  category: string;
  due_date: string;
  remaining: number;
  is_estimate: boolean;
}

export interface ExportRevenue {
  sale_order_id: number;
  paid_on: string;
  client_name: string | null;
  payment_type: string | null;
  gross: number;
  discount: number;
  refunded: boolean;
}

export interface ExportExpense {
  source: 'expense' | 'partner';
  id: number;
  description: string;
  category: string;
  competence_month: string;
  due_date: string;
  amount: number;
  paid_amount: number;
  paid_on: string | null;
  account_name: string | null;
  counterparty: string | null;
  cost_type: string;
  attachments: number;
}

export interface FinanceReportsRepository {
  cashAccounts(monthStart: string, monthEnd: string): Promise<CashAccount[]>;
  cashFlows(monthStart: string, monthEnd: string): Promise<CashFlowRow[]>;
  /** Entradas e saídas consolidadas por mês (sem transferências) e saldo no fim de cada mês. */
  cashHistory(fromMonth: string, toMonth: string): Promise<Array<MonthlyNet & { closing: number }>>;
  balanceOn(date: string): Promise<number>;
  openReceivables(): Promise<OpenReceivable[]>;
  openExpenses(until: string): Promise<OpenExpense[]>;
  futureExpenses(fromMonth: string, toMonth: string): Promise<ProjectionMonthInput[]>;
  goals(): Promise<FinanceGoals>;
  saveGoals(goals: FinanceGoals, userId: string): Promise<void>;
  projectionSettings(): Promise<ProjectionSettings>;
  saveProjectionSettings(settings: ProjectionSettings, userId: string): Promise<void>;
  profitabilityRows(startDate: string, endDate: string): Promise<{ orders: ProfitOrder[]; items: ProfitItem[] }>;
  exportRevenues(month: string): Promise<ExportRevenue[]>;
  exportExpenses(month: string): Promise<ExportExpense[]>;
  exportAttachments(month: string): Promise<Array<{ expense_id: number; file_name: string; content: Buffer }>>;
}

const EMPTY_GOALS: FinanceGoals = {
  gross_margin_min: null,
  ebitda_margin_min: null,
  cash_min: null,
  runway_min_months: null,
  cac_max: null,
  mer_min: null,
};

/** Vendas pagas ou estornadas no período, cada uma uma vez (mesma regra da DRE). */
const SALES = (start: string, end: string) => `
  select distinct on (so.id)
         so.id, so.client_id,
         to_char(coalesce(p.paid_at, so.created_at), 'YYYY-MM') as month,
         to_char((coalesce(p.paid_at, so.created_at) at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') as paid_on,
         coalesce(so.total_amount, 0) + coalesce(so.discount, 0) as gross,
         coalesce(so.discount, 0) as discount,
         p.status = 'refunded' as refunded,
         p.payment_type
    from orders.sale_orders so
    join orders.abacatepay_payments p on p.sale_order_id = so.id
   where ((p.payment_status = 'paid' and p.processed_at is not null and so.status <> 'cancelled') or p.status = 'refunded')
     and coalesce(p.paid_at, so.created_at)::date between ${start}::date and ${end}::date
   order by so.id, (p.status = 'refunded') desc, p.paid_at desc nulls last`;

export function createPgFinanceReportsRepository(db: Pick<Pool, 'query'>): FinanceReportsRepository {
  return {
    async cashAccounts(monthStart, monthEnd) {
      const { rows } = await db.query<CashAccount>(
        `select a.id::int, a.name, a.is_active, to_char(a.opening_date, 'YYYY-MM-DD') as opening_date,
                case when a.opening_date <= $2::date then round(a.opening_balance + coalesce((
                  select sum(case when t.transaction_type = 'in' then t.amount else -t.amount end)
                    from finance.transactions t
                   where t.account_id = a.id and ${DAY} >= a.opening_date and ${DAY} < $1::date), 0), 2)::float8 end as opening
           from finance.accounts a
          order by a.is_central desc, lower(a.name)`,
        [monthStart, monthEnd],
      );
      return rows;
    },

    async cashFlows(monthStart, monthEnd) {
      const { rows } = await db.query<CashFlowRow>(
        `select t.account_id::int, ${FLOW_KIND} as kind, sum(t.amount)::float8 as amount
           from finance.transactions t
           join finance.accounts a on a.id = t.account_id
           left join finance.expenses e on t.reference_type = 'expense' and e.id = t.reference_id
          where ${DAY} between $1::date and $2::date and ${DAY} >= a.opening_date
          group by 1, 2`,
        [monthStart, monthEnd],
      );
      return rows;
    },

    async cashHistory(fromMonth, toMonth) {
      const { rows } = await db.query<MonthlyNet & { closing: number }>(
        `with months as (
           select generate_series(($1 || '-01')::date, ($2 || '-01')::date, interval '1 month')::date as start
         ), flows as (
           select date_trunc('month', ${DAY})::date as start,
                  sum(t.amount) filter (where t.transaction_type = 'in') as inflow,
                  sum(t.amount) filter (where t.transaction_type = 'out') as outflow
             from finance.transactions t
             join finance.accounts a on a.id = t.account_id
            where t.transfer_id is null and ${DAY} >= a.opening_date
            group by 1
         )
         select to_char(m.start, 'YYYY-MM') as month,
                coalesce(f.inflow, 0)::float8 as inflow,
                coalesce(f.outflow, 0)::float8 as outflow,
                round(coalesce((
                  select sum(a.opening_balance) from finance.accounts a
                   where a.opening_date <= (m.start + interval '1 month - 1 day')::date), 0)
                  + coalesce((
                  select sum(case when t.transaction_type = 'in' then t.amount else -t.amount end)
                    from finance.transactions t
                    join finance.accounts a on a.id = t.account_id
                   where ${DAY} >= a.opening_date and ${DAY} < (m.start + interval '1 month')::date), 0), 2)::float8 as closing
           from months m
           left join flows f on f.start = m.start
          order by m.start`,
        [fromMonth, toMonth],
      );
      return rows;
    },

    async balanceOn(date) {
      const { rows } = await db.query<{ balance: number }>(
        `select coalesce(sum(a.opening_balance + coalesce((
                  select sum(case when t.transaction_type = 'in' then t.amount else -t.amount end)
                    from finance.transactions t
                   where t.account_id = a.id and ${DAY} between a.opening_date and $1::date), 0)), 0)::float8 as balance
           from finance.accounts a
          where a.is_active and a.opening_date <= $1::date`,
        [date],
      );
      return Math.round(rows[0].balance * 100) / 100;
    },

    async openReceivables() {
      const { rows } = await db.query<OpenReceivable>(
        `select r.sale_order_id::int, c.full_name as client_name, to_char(r.due_date, 'YYYY-MM-DD') as due_date,
                round(r.amount - coalesce((select sum(t.amount) from finance.transactions t
                                            where t.reference_type = 'receivable' and t.reference_id = r.id), 0), 2)::float8 as open_amount
           from finance.receivables r
           join orders.sale_orders so on so.id = r.sale_order_id
           left join contacts.clients c on c.id = so.client_id
          where r.settled_at is null
          order by r.due_date`,
      );
      return rows.filter((row) => row.open_amount > 0);
    },

    async openExpenses(until) {
      const { rows } = await db.query<OpenExpense>(
        `select e.id::int, e.description, e.category, to_char(e.due_date, 'YYYY-MM-DD') as due_date,
                round(e.amount - coalesce((select sum(t.amount) from finance.transactions t
                                            where t.reference_type = 'expense' and t.reference_id = e.id), 0), 2)::float8 as remaining,
                e.is_estimate
           from finance.expenses e
          where e.due_date <= $1::date
          order by e.due_date, e.id`,
        [until],
      );
      return rows.filter((row) => row.remaining > 0);
    },

    async futureExpenses(fromMonth, toMonth) {
      const { rows } = await db.query<ProjectionMonthInput>(
        `select to_char(m.start, 'YYYY-MM') as month,
                coalesce(sum(e.amount) filter (where e.category in ('marketing', 'commercial', 'operational', 'administrative', 'financial')), 0)::float8 as expenses,
                coalesce(sum(e.amount) filter (where e.category = 'owner_withdrawal'), 0)::float8 as withdrawals
           from generate_series(($1 || '-01')::date, ($2 || '-01')::date, interval '1 month') as m(start)
           left join finance.expenses e on e.competence_month = m.start::date
          group by m.start
          order by m.start`,
        [fromMonth, toMonth],
      );
      return rows;
    },

    async goals() {
      const { rows } = await db.query<FinanceGoals>(
        `select gross_margin_min::float8, ebitda_margin_min::float8, cash_min::float8, runway_min_months::float8,
                cac_max::float8, mer_min::float8
           from finance.goals where id`,
      );
      return rows[0] ?? EMPTY_GOALS;
    },

    async saveGoals(goals, userId) {
      await db.query(
        `with before as (
           select * from finance.goals where id
         ), saved as (
           insert into finance.goals (id, gross_margin_min, ebitda_margin_min, cash_min, runway_min_months, cac_max, mer_min, updated_by, updated_at)
           values (true, $2, $3, $4, $5, $6, $7, $1::uuid, now())
           on conflict (id) do update
             set gross_margin_min = excluded.gross_margin_min, ebitda_margin_min = excluded.ebitda_margin_min,
                 cash_min = excluded.cash_min, runway_min_months = excluded.runway_min_months, cac_max = excluded.cac_max,
                 mer_min = excluded.mer_min, updated_by = excluded.updated_by, updated_at = now()
           returning *
         )
         ${AUDIT} select $1::uuid, 'goals', 'edit', 'finance_goals', 'goals',
                jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', (select to_jsonb(s) from saved s))`,
        [userId, goals.gross_margin_min, goals.ebitda_margin_min, goals.cash_min, goals.runway_min_months, goals.cac_max, goals.mer_min],
      );
    },

    async projectionSettings() {
      const { rows } = await db.query<ProjectionSettings>(
        `select pessimistic_pct::float8, base_pct::float8, optimistic_pct::float8 from finance.projection_settings where id`,
      );
      return rows[0] ?? { pessimistic_pct: -5, base_pct: 0, optimistic_pct: 5 };
    },

    async saveProjectionSettings(settings, userId) {
      await db.query(
        `with before as (
           select * from finance.projection_settings where id
         ), saved as (
           insert into finance.projection_settings (id, pessimistic_pct, base_pct, optimistic_pct, updated_by, updated_at)
           values (true, $2, $3, $4, $1::uuid, now())
           on conflict (id) do update
             set pessimistic_pct = excluded.pessimistic_pct, base_pct = excluded.base_pct,
                 optimistic_pct = excluded.optimistic_pct, updated_by = excluded.updated_by, updated_at = now()
           returning *
         )
         ${AUDIT} select $1::uuid, 'cash', 'edit', 'projection_settings', 'projection',
                jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', (select to_jsonb(s) from saved s))`,
        [userId, settings.pessimistic_pct, settings.base_pct, settings.optimistic_pct],
      );
    },

    async profitabilityRows(startDate, endDate) {
      const { rows: orders } = await db.query<ProfitOrder>(
        `with sales as (${SALES('$1', '$2')})
         select s.id::int as sale_order_id, s.month, s.paid_on as sold_on, c.full_name as client_name, s.payment_type,
                s.gross::float8 as gross, s.discount::float8 as discount, s.refunded,
                coalesce((select coalesce(nullif(sh.selected_quote->>'custom_price', '')::numeric, nullif(sh.selected_quote->>'price', '')::numeric, 0)
                            from hub.shipments sh
                           where sh.sale_order_id = s.id and sh.stage in ('purchased', 'generated', 'saved')
                           limit 1), 0)::float8 as label_cost
           from sales s
           left join contacts.clients c on c.id = s.client_id`,
        [startDate, endDate],
      );
      const { rows: items } = await db.query<ProfitItem>(
        `with sales as (${SALES('$1', '$2')})
         select soi.sale_order_id::int, soi.product_id::int, p.name as product_name, b.name as brand_name,
                soi.quantity::float8 as quantity, coalesce(soi.total_price, 0)::float8 as value,
                coalesce(soi.cmv_cost, soi.quantity * coalesce(p.cost_price, 0))::float8 as cmv
           from orders.sale_order_items soi
           join sales s on s.id = soi.sale_order_id
           join catalog.products p on p.id = soi.product_id
           left join catalog.brands b on b.id = p.brand_id`,
        [startDate, endDate],
      );
      return { orders, items };
    },

    async exportRevenues(month) {
      const { rows } = await db.query<ExportRevenue>(
        `with sales as (${SALES(`($1 || '-01')`, `(($1 || '-01')::date + interval '1 month - 1 day')`)})
         select s.id::int as sale_order_id, s.paid_on, c.full_name as client_name, s.payment_type,
                s.gross::float8 as gross, s.discount::float8 as discount, s.refunded
           from sales s
           left join contacts.clients c on c.id = s.client_id
          order by s.paid_on, s.id`,
        [month],
      );
      return rows;
    },

    async exportExpenses(month) {
      const { rows } = await db.query<ExportExpense>(
        `select 'expense' as source, e.id::int, e.description, e.category, to_char(e.competence_month, 'YYYY-MM') as competence_month,
                to_char(e.due_date, 'YYYY-MM-DD') as due_date, e.amount::float8 as amount,
                coalesce(p.paid, 0)::float8 as paid_amount, to_char(p.last_paid, 'YYYY-MM-DD') as paid_on,
                coalesce(pa.name, a.name) as account_name, e.counterparty, e.cost_type,
                (select count(*)::int from finance.expense_attachments x where x.expense_id = e.id) as attachments
           from finance.expenses e
           left join finance.accounts a on a.id = e.account_id
           left join lateral (
             select sum(t.amount) as paid, max(${DAY}) as last_paid, max(t.account_id) as account_id
               from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id
           ) p on true
           left join finance.accounts pa on pa.id = p.account_id
          where e.competence_month = ($1 || '-01')::date
         union all
         select 'partner', pp.id::int, 'Pagamento a ' || coalesce(ath.name, 'parceiro'), 'marketing',
                to_char((pp.created_at at time zone 'America/Sao_Paulo')::date, 'YYYY-MM'),
                to_char((pp.created_at at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD'), pp.amount::float8, pp.amount::float8,
                to_char((pp.created_at at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD'),
                a.name, ath.name, 'variable', 0
           from contacts.partner_payments pp
           left join contacts.athletes ath on ath.id = pp.partner_id
           left join finance.accounts a on a.id = pp.cash_account_id
          where pp.status = 'completed'
            and to_char(pp.created_at, 'YYYY-MM') = $1
          order by due_date, id`,
        [month],
      );
      return rows;
    },

    async exportAttachments(month) {
      const { rows } = await db.query<{ expense_id: number; file_name: string; content: Buffer }>(
        `select x.expense_id::int, x.file_name, x.content
           from finance.expense_attachments x
           join finance.expenses e on e.id = x.expense_id
          where e.competence_month = ($1 || '-01')::date
          order by x.expense_id, x.id`,
        [month],
      );
      return rows;
    },
  };
}
