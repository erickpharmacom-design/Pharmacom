import type { Pool } from 'pg';
import type { DateRange } from './dashboard.repository.js';

/** Somas de um mês, como saem do banco (antes de aplicar a alíquota). */
export interface IncomeMonthRaw {
  /** "2026-10" */
  month: string;
  /** Faturamento antes dos descontos: pedidos pagos + pedidos estornados. */
  gross_revenue: number;
  refunds: number;
  discounts: number;
  cmv: number;
  /** Custo das etiquetas compradas no Melhor Envio pelo hub. */
  label_costs: number;
  /** Pagamentos concluídos a parceiros (dinheiro e produto). */
  partner_payments: number;
}

export interface TaxRate {
  /** "2026-10" */
  month: string;
  rate_pct: number;
}

export type TaxRateSource = 'month' | 'previous' | 'missing';

export interface IncomeStatementLines {
  gross_revenue: number;
  taxes: number;
  refunds: number;
  discounts: number;
  net_revenue: number;
  cmv: number;
  gross_profit: number;
  label_costs: number;
  partner_payments: number;
  operating_expenses: number;
  operating_result: number;
}

export interface IncomeStatementMonth extends IncomeStatementLines {
  month: string;
  /** Alíquota aplicada no mês; null quando nenhum mês tem alíquota informada. */
  tax_rate_pct: number | null;
  /** month: informada para o mês; previous: a do último mês informado (estimativa); missing: nenhuma. */
  tax_rate_source: TaxRateSource;
}

export interface IncomeStatement {
  months: IncomeStatementMonth[];
  totals: IncomeStatementLines;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const LINE_KEYS: (keyof IncomeStatementLines)[] = [
  'gross_revenue', 'taxes', 'refunds', 'discounts', 'net_revenue', 'cmv', 'gross_profit',
  'label_costs', 'partner_payments', 'operating_expenses', 'operating_result',
];

/** Alíquota do mês ou, sem ela, a do último mês anterior informado. */
export function rateForMonth(month: string, rates: TaxRate[]): { rate: number | null; source: TaxRateSource } {
  const exact = rates.find((rate) => rate.month === month);
  if (exact) return { rate: exact.rate_pct, source: 'month' };
  const previous = rates.filter((rate) => rate.month < month).sort((a, b) => b.month.localeCompare(a.month))[0];
  return previous ? { rate: previous.rate_pct, source: 'previous' } : { rate: null, source: 'missing' };
}

/**
 * Monta a DRE mês a mês. Imposto = (receita bruta − devoluções − descontos) × alíquota do mês,
 * a mesma base do Simples Nacional (receita sem vendas canceladas e descontos incondicionais).
 */
export function buildIncomeStatement(raw: IncomeMonthRaw[], rates: TaxRate[]): IncomeStatement {
  const months = [...raw]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((row): IncomeStatementMonth => {
      const { rate, source } = rateForMonth(row.month, rates);
      const taxBase = row.gross_revenue - row.refunds - row.discounts;
      const taxes = rate === null ? 0 : round2((Math.max(taxBase, 0) * rate) / 100);
      const netRevenue = round2(taxBase - taxes);
      const grossProfit = round2(netRevenue - row.cmv);
      const operatingExpenses = round2(row.label_costs + row.partner_payments);
      return {
        month: row.month,
        tax_rate_pct: rate,
        tax_rate_source: source,
        gross_revenue: round2(row.gross_revenue),
        taxes,
        refunds: round2(row.refunds),
        discounts: round2(row.discounts),
        net_revenue: netRevenue,
        cmv: round2(row.cmv),
        gross_profit: grossProfit,
        label_costs: round2(row.label_costs),
        partner_payments: round2(row.partner_payments),
        operating_expenses: operatingExpenses,
        operating_result: round2(grossProfit - operatingExpenses),
      };
    });

  const totals = Object.fromEntries(
    LINE_KEYS.map((key) => [key, round2(months.reduce((sum, month) => sum + month[key], 0))]),
  ) as unknown as IncomeStatementLines;
  return { months, totals };
}

export interface IncomeStatementRepository {
  incomeStatement(range: DateRange): Promise<IncomeStatement>;
  taxRates(): Promise<TaxRate[]>;
  saveTaxRate(rate: TaxRate, updatedBy: string | null): Promise<void>;
}

export function createPgIncomeStatementRepository(db: Pick<Pool, 'query'>): IncomeStatementRepository {
  const taxRates = async () => {
    const { rows } = await db.query<TaxRate>(
      `select to_char(month, 'YYYY-MM') as month, rate_pct::float8 as rate_pct
         from hub.monthly_tax_rates order by month`,
    );
    return rows;
  };

  return {
    taxRates,

    // Mesma regra de venda paga de orders.v_paid_sales, mais os pedidos estornados (entram na
    // receita bruta e saem como devolução). Cada pedido conta uma vez, no mês do pagamento.
    async incomeStatement({ startDate, endDate }) {
      const { rows } = await db.query<IncomeMonthRaw>(
        `with sales as (
           select distinct on (so.id)
                  so.id,
                  to_char(coalesce(p.paid_at, so.created_at), 'YYYY-MM') as month,
                  coalesce(so.total_amount, 0) + coalesce(so.discount, 0) as gross,
                  coalesce(so.discount, 0) as discount,
                  p.status = 'refunded' as refunded
             from orders.sale_orders so
             join orders.abacatepay_payments p on p.sale_order_id = so.id
            where ((p.payment_status = 'paid' and p.processed_at is not null and so.status <> 'cancelled')
                   or p.status = 'refunded')
              and coalesce(p.paid_at, so.created_at)::date between $1::date and $2::date
            order by so.id, (p.status = 'refunded') desc, p.paid_at desc nulls last
         ), cmv as (
           select soi.sale_order_id, sum(soi.quantity * coalesce(pr.cost_price, 0)) as cmv
             from orders.sale_order_items soi
             join sales s on s.id = soi.sale_order_id and not s.refunded
             left join catalog.products pr on pr.id = soi.product_id
            group by soi.sale_order_id
         ), labels as (
           select sh.sale_order_id,
                  coalesce(nullif(sh.selected_quote->>'custom_price', '')::numeric,
                           nullif(sh.selected_quote->>'price', '')::numeric, 0) as cost
             from hub.shipments sh
            where sh.stage in ('purchased', 'generated', 'saved')
         ), by_month as (
           select s.month,
                  sum(s.gross) as gross_revenue,
                  sum(s.gross - s.discount) filter (where s.refunded) as refunds,
                  sum(s.discount) filter (where not s.refunded) as discounts,
                  sum(c.cmv) as cmv,
                  sum(l.cost) as label_costs
             from sales s
             left join cmv c on c.sale_order_id = s.id
             left join labels l on l.sale_order_id = s.id
            group by s.month
         ), partners as (
           select to_char(pp.created_at, 'YYYY-MM') as month, sum(pp.amount) as partner_payments
             from contacts.partner_payments pp
            where pp.status = 'completed'
              and pp.created_at::date between $1::date and $2::date
            group by 1
         )
         select coalesce(b.month, pa.month) as month,
                coalesce(b.gross_revenue, 0)::float8 as gross_revenue,
                coalesce(b.refunds, 0)::float8 as refunds,
                coalesce(b.discounts, 0)::float8 as discounts,
                coalesce(b.cmv, 0)::float8 as cmv,
                coalesce(b.label_costs, 0)::float8 as label_costs,
                coalesce(pa.partner_payments, 0)::float8 as partner_payments
           from by_month b
           full join partners pa on pa.month = b.month
          order by 1`,
        [startDate, endDate],
      );
      return buildIncomeStatement(rows, await taxRates());
    },

    async saveTaxRate({ month, rate_pct }, updatedBy) {
      await db.query(
        `insert into hub.monthly_tax_rates (month, rate_pct, updated_by, updated_at)
         values (($1 || '-01')::date, $2, $3, now())
         on conflict (month) do update
           set rate_pct = excluded.rate_pct, updated_by = excluded.updated_by, updated_at = now()`,
        [month, rate_pct, updatedBy],
      );
    },
  };
}
