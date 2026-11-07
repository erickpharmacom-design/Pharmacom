import type { Pool } from 'pg';
import type { DateRange } from './dashboard.repository.js';

// DRE gerencial por competência (RN-70 a RN-73 de docs/financeiro/regras-de-negocio.md):
// receita → impostos (DAS lançado ou alíquota) → CMV gravado e perdas → OPEX por categoria
// → EBITDA → despesas financeiras → resultado gerencial, mais os indicadores do mês.
// Compra de estoque e retirada de sócios ficam fora (RN-71).

/** Somas de um mês, como saem do banco (antes de aplicar a alíquota). */
export interface IncomeMonthRaw {
  /** "2026-10" */
  month: string;
  /** Faturamento antes dos descontos: pedidos pagos (inclui fiado recebido) + pedidos estornados. */
  gross_revenue: number;
  refunds: number;
  discounts: number;
  /** Custo gravado nos itens vendidos (PEPS, RN-62). */
  cmv: number;
  /** Perdas e ajustes de saída de estoque, pelo custo das camadas (RN-64). */
  cmv_extra: number;
  /** Etiquetas compradas no Melhor Envio pelo hub (entram em Operacional). */
  label_costs: number;
  /** Pagamentos concluídos a parceiros, dinheiro e produto (entram em Marketing, RN-47). */
  partner_payments: number;
  /** Despesas lançadas na competência, por categoria. */
  exp_marketing: number;
  exp_commercial: number;
  exp_operational: number;
  exp_administrative: number;
  /** DAS e outras guias lançadas; 0 = usa a alíquota (RN-44). */
  exp_taxes: number;
  exp_financial: number;
  /** OPEX + financeiro lançados como variáveis / fixos (RN-42). */
  exp_variable: number;
  exp_fixed: number;
  /** Marketing marcado como custo de aquisição de clientes (RN-42). */
  exp_acquisition: number;
  /** Pedidos pagos (sem os estornados). */
  orders: number;
  /** Clientes com a primeira compra paga no mês. */
  new_clients: number;
}

export interface TaxRate {
  /** "2026-10" */
  month: string;
  rate_pct: number;
}

export type TaxRateSource = 'month' | 'previous' | 'missing';
/** das: imposto lançado em Despesas; os demais: estimativa pela alíquota. */
export type TaxSource = 'das' | TaxRateSource;

export interface IncomeStatementLines {
  gross_revenue: number;
  refunds: number;
  discounts: number;
  taxes: number;
  net_revenue: number;
  cmv: number;
  cmv_extra: number;
  gross_profit: number;
  marketing: number;
  partner_payments: number;
  commercial: number;
  operational: number;
  label_costs: number;
  administrative: number;
  opex: number;
  ebitda: number;
  financial: number;
  result: number;
  // Bases dos indicadores.
  variable_expenses: number;
  fixed_expenses: number;
  acquisition_cost: number;
  orders: number;
  new_clients: number;
}

/** Indicadores; null = não dá para calcular (a tela mostra "—", RN-73). */
export interface IncomeIndicators {
  gross_margin_pct: number | null;
  ebitda_margin_pct: number | null;
  result_margin_pct: number | null;
  contribution_margin_pct: number | null;
  /** Receita bruta que cobre as despesas fixas. */
  break_even: number | null;
  mer: number | null;
  cac: number | null;
  avg_ticket: number | null;
}

export interface IncomeStatementMonth extends IncomeStatementLines, IncomeIndicators {
  month: string;
  /** Alíquota aplicada no mês; null quando nenhum mês tem alíquota informada. */
  tax_rate_pct: number | null;
  tax_rate_source: TaxRateSource;
  /** De onde veio o imposto do mês: DAS lançado ou alíquota. */
  tax_source: TaxSource;
}

export interface IncomeStatement {
  months: IncomeStatementMonth[];
  totals: IncomeStatementLines & IncomeIndicators;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const ratio = (value: number, base: number, scale = 100) => (base > 0 ? round2((value / base) * scale) : null);

const LINE_KEYS: (keyof IncomeStatementLines)[] = [
  'gross_revenue', 'refunds', 'discounts', 'taxes', 'net_revenue', 'cmv', 'cmv_extra', 'gross_profit',
  'marketing', 'partner_payments', 'commercial', 'operational', 'label_costs', 'administrative', 'opex',
  'ebitda', 'financial', 'result', 'variable_expenses', 'fixed_expenses', 'acquisition_cost', 'orders', 'new_clients',
];

/** Alíquota do mês ou, sem ela, a do último mês anterior informado. */
export function rateForMonth(month: string, rates: TaxRate[]): { rate: number | null; source: TaxRateSource } {
  const exact = rates.find((rate) => rate.month === month);
  if (exact) return { rate: exact.rate_pct, source: 'month' };
  const previous = rates.filter((rate) => rate.month < month).sort((a, b) => b.month.localeCompare(a.month))[0];
  return previous ? { rate: previous.rate_pct, source: 'previous' } : { rate: null, source: 'missing' };
}

/**
 * Indicadores (RN-72): margens sobre a receita líquida; margem de contribuição =
 * (receita líquida − CMV − despesas variáveis) ÷ receita bruta; ponto de equilíbrio = fixas ÷ contribuição;
 * MER = receita bruta ÷ marketing; CAC = custo de aquisição ÷ clientes novos.
 */
export function indicatorsFor(lines: IncomeStatementLines): IncomeIndicators {
  const contribution = lines.net_revenue - lines.cmv - lines.cmv_extra - lines.variable_expenses;
  const contributionPct = ratio(contribution, lines.gross_revenue);
  return {
    gross_margin_pct: ratio(lines.gross_profit, lines.net_revenue),
    ebitda_margin_pct: ratio(lines.ebitda, lines.net_revenue),
    result_margin_pct: ratio(lines.result, lines.net_revenue),
    contribution_margin_pct: contributionPct,
    break_even: contributionPct !== null && contributionPct > 0 ? round2(lines.fixed_expenses / (contributionPct / 100)) : null,
    mer: lines.marketing > 0 ? round2(lines.gross_revenue / lines.marketing) : null,
    cac: lines.new_clients > 0 && lines.acquisition_cost > 0 ? round2(lines.acquisition_cost / lines.new_clients) : null,
    avg_ticket: lines.orders > 0 ? round2((lines.gross_revenue - lines.refunds) / lines.orders) : null,
  };
}

/**
 * Monta a DRE mês a mês. Imposto: DAS lançado na competência; sem lançamento, (receita bruta −
 * devoluções − descontos) × alíquota do mês, a mesma base do Simples Nacional.
 */
export function buildIncomeStatement(raw: IncomeMonthRaw[], rates: TaxRate[]): IncomeStatement {
  const months = [...raw]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((row): IncomeStatementMonth => {
      const { rate, source } = rateForMonth(row.month, rates);
      const taxBase = row.gross_revenue - row.refunds - row.discounts;
      const estimated = rate === null ? 0 : round2((Math.max(taxBase, 0) * rate) / 100);
      const taxes = row.exp_taxes > 0 ? round2(row.exp_taxes) : estimated;
      const netRevenue = round2(taxBase - taxes);
      const grossProfit = round2(netRevenue - row.cmv - row.cmv_extra);
      const marketing = round2(row.exp_marketing + row.partner_payments);
      const operational = round2(row.exp_operational + row.label_costs);
      const opex = round2(marketing + row.exp_commercial + operational + row.exp_administrative);
      const ebitda = round2(grossProfit - opex);
      const lines: IncomeStatementLines = {
        gross_revenue: round2(row.gross_revenue),
        refunds: round2(row.refunds),
        discounts: round2(row.discounts),
        taxes,
        net_revenue: netRevenue,
        cmv: round2(row.cmv),
        cmv_extra: round2(row.cmv_extra),
        gross_profit: grossProfit,
        marketing,
        partner_payments: round2(row.partner_payments),
        commercial: round2(row.exp_commercial),
        operational,
        label_costs: round2(row.label_costs),
        administrative: round2(row.exp_administrative),
        opex,
        ebitda,
        financial: round2(row.exp_financial),
        result: round2(ebitda - row.exp_financial),
        // Etiquetas e pagamentos a parceiros variam com as vendas.
        variable_expenses: round2(row.exp_variable + row.label_costs + row.partner_payments),
        fixed_expenses: round2(row.exp_fixed),
        acquisition_cost: round2(row.exp_acquisition + row.partner_payments),
        orders: row.orders,
        new_clients: row.new_clients,
      };
      return {
        month: row.month,
        tax_rate_pct: rate,
        tax_rate_source: source,
        tax_source: row.exp_taxes > 0 ? 'das' : source,
        ...lines,
        ...indicatorsFor(lines),
      };
    });

  const lines = Object.fromEntries(
    LINE_KEYS.map((key) => [key, round2(months.reduce((sum, month) => sum + month[key], 0))]),
  ) as unknown as IncomeStatementLines;
  return { months, totals: { ...lines, ...indicatorsFor(lines) } };
}

export interface IncomeStatementRepository {
  incomeStatement(range: DateRange): Promise<IncomeStatement>;
  taxRates(): Promise<TaxRate[]>;
  saveTaxRate(rate: TaxRate, updatedBy: string | null): Promise<void>;
}

const SP_DAY = (column: string) => `(${column} at time zone 'America/Sao_Paulo')::date`;
const OPEX = `('marketing', 'commercial', 'operational', 'administrative', 'financial')`;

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

    // Vendas: mesma regra de venda paga de orders.v_paid_sales, mais os pedidos estornados (entram na
    // receita bruta e saem como devolução). Cada pedido conta uma vez, no mês do pagamento.
    // Despesas: pela competência; os meses do período entram inteiros.
    async incomeStatement({ startDate, endDate }) {
      const { rows } = await db.query<IncomeMonthRaw>(
        `with sales as (
           select distinct on (so.id)
                  so.id,
                  so.client_id,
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
           select soi.sale_order_id, sum(coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0))) as cmv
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
         ), first_sale as (
           select distinct on (ps.client_id) ps.client_id, to_char(ps.sold_at, 'YYYY-MM') as month, ps.sold_at
             from orders.v_paid_sales ps
            order by ps.client_id, ps.sold_at, ps.sale_order_id
         ), sales_by_month as (
           select s.month,
                  sum(s.gross) as gross_revenue,
                  sum(s.gross - s.discount) filter (where s.refunded) as refunds,
                  sum(s.discount) filter (where not s.refunded) as discounts,
                  sum(c.cmv) as cmv,
                  sum(l.cost) as label_costs,
                  count(*) filter (where not s.refunded) as orders
             from sales s
             left join cmv c on c.sale_order_id = s.id
             left join labels l on l.sale_order_id = s.id
            group by s.month
         ), new_clients as (
           select month, count(*) as new_clients
             from first_sale
            where sold_at::date between $1::date and $2::date
            group by month
         ), partners as (
           select to_char(pp.created_at, 'YYYY-MM') as month, sum(pp.amount) as partner_payments
             from contacts.partner_payments pp
            where pp.status = 'completed'
              and pp.created_at::date between $1::date and $2::date
            group by 1
         ), losses as (
           -- Saídas de estoque que não são venda nem pagamento a parceiro (perda, avaria, ajuste).
           select to_char(${SP_DAY('sm.moved_at')}, 'YYYY-MM') as month, sum(c.quantity * c.unit_cost) as cmv_extra
             from inventory.cost_consumptions c
             join inventory.stock_movements sm on sm.id = c.stock_movement_id
            where sm.quantity < 0
              and coalesce(sm.reference_type, '') not in ('sale_order', 'partner_product_payment')
              and ${SP_DAY('sm.moved_at')} between $1::date and $2::date
            group by 1
         ), expenses as (
           select to_char(e.competence_month, 'YYYY-MM') as month,
                  sum(e.amount) filter (where e.category = 'marketing') as exp_marketing,
                  sum(e.amount) filter (where e.category = 'commercial') as exp_commercial,
                  sum(e.amount) filter (where e.category = 'operational') as exp_operational,
                  sum(e.amount) filter (where e.category = 'administrative') as exp_administrative,
                  sum(e.amount) filter (where e.category = 'taxes') as exp_taxes,
                  sum(e.amount) filter (where e.category = 'financial') as exp_financial,
                  sum(e.amount) filter (where e.category in ${OPEX} and e.cost_type = 'variable') as exp_variable,
                  sum(e.amount) filter (where e.category in ${OPEX} and e.cost_type = 'fixed') as exp_fixed,
                  sum(e.amount) filter (where e.category = 'marketing' and e.is_acquisition_cost) as exp_acquisition
             from finance.expenses e
            where e.competence_month between date_trunc('month', $1::date) and $2::date
              and e.category not in ('inventory', 'owner_withdrawal')
            group by 1
         ), months as (
           select month from sales_by_month union select month from partners union select month from losses
           union select month from expenses union select month from new_clients
         )
         select m.month,
                coalesce(s.gross_revenue, 0)::float8 as gross_revenue,
                coalesce(s.refunds, 0)::float8 as refunds,
                coalesce(s.discounts, 0)::float8 as discounts,
                coalesce(s.cmv, 0)::float8 as cmv,
                coalesce(lo.cmv_extra, 0)::float8 as cmv_extra,
                coalesce(s.label_costs, 0)::float8 as label_costs,
                coalesce(pa.partner_payments, 0)::float8 as partner_payments,
                coalesce(e.exp_marketing, 0)::float8 as exp_marketing,
                coalesce(e.exp_commercial, 0)::float8 as exp_commercial,
                coalesce(e.exp_operational, 0)::float8 as exp_operational,
                coalesce(e.exp_administrative, 0)::float8 as exp_administrative,
                coalesce(e.exp_taxes, 0)::float8 as exp_taxes,
                coalesce(e.exp_financial, 0)::float8 as exp_financial,
                coalesce(e.exp_variable, 0)::float8 as exp_variable,
                coalesce(e.exp_fixed, 0)::float8 as exp_fixed,
                coalesce(e.exp_acquisition, 0)::float8 as exp_acquisition,
                coalesce(s.orders, 0)::int as orders,
                coalesce(n.new_clients, 0)::int as new_clients
           from months m
           left join sales_by_month s on s.month = m.month
           left join partners pa on pa.month = m.month
           left join losses lo on lo.month = m.month
           left join expenses e on e.month = m.month
           left join new_clients n on n.month = m.month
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
