import { financePost as post } from './finance-accounts.service';

const n = (value: unknown) => Number(value ?? 0) || 0;
const nOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));
const obj = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

// ── Metas (RN-110, RN-111) ────────────────────────────────────────────────────

export interface FinanceGoals {
  grossMarginMin: number | null;
  ebitdaMarginMin: number | null;
  cashMin: number | null;
  runwayMinMonths: number | null;
  cacMax: number | null;
  merMin: number | null;
}

export const getFinanceGoals = async (): Promise<FinanceGoals> => {
  const goals = obj((await post('/finance/get_finance_goals', {}, 'Falha ao carregar as metas.'))?.goals);
  return {
    grossMarginMin: nOrNull(goals.gross_margin_min),
    ebitdaMarginMin: nOrNull(goals.ebitda_margin_min),
    cashMin: nOrNull(goals.cash_min),
    runwayMinMonths: nOrNull(goals.runway_min_months),
    cacMax: nOrNull(goals.cac_max),
    merMin: nOrNull(goals.mer_min)
  };
};

export const saveFinanceGoals = async (goals: FinanceGoals) => {
  await post(
    '/finance/save_finance_goals',
    {
      gross_margin_min: goals.grossMarginMin,
      ebitda_margin_min: goals.ebitdaMarginMin,
      cash_min: goals.cashMin,
      runway_min_months: goals.runwayMinMonths,
      cac_max: goals.cacMax,
      mer_min: goals.merMin
    },
    'Falha ao salvar as metas.'
  );
};

// ── Alertas do sino (RN-112) ──────────────────────────────────────────────────

export interface FinanceAlert {
  key: string;
  label: string;
  detail: string;
  value: string;
  severity: 'danger' | 'warning';
  to: string;
}

const toAlerts = (data: Record<string, unknown> | null): FinanceAlert[] =>
  rows(data?.alerts).map((row) => ({
    key: String(row.key ?? ''),
    label: String(row.label ?? ''),
    detail: String(row.detail ?? ''),
    value: String(row.value ?? ''),
    severity: row.severity === 'danger' ? 'danger' : 'warning',
    to: String(row.to ?? '/dashboard')
  }));

export const getResultAlerts = async () => toAlerts(await post('/finance/get_result_alerts', {}, 'Falha ao carregar os alertas.'));
export const getCashAlerts = async () => toAlerts(await post('/finance/get_cash_alerts', {}, 'Falha ao carregar os alertas de caixa.'));

// ── Caixa (RN-80 a RN-83) ─────────────────────────────────────────────────────

export const INFLOW_LABELS = {
  sales: 'Recebimentos de vendas',
  receivables: 'Fiado recebido',
  other_in: 'Outras entradas',
  transfer_in: 'Transferências recebidas'
} as const;
export const OUTFLOW_LABELS = {
  purchases: 'Compras de estoque',
  expenses: 'Despesas',
  taxes: 'Impostos',
  financial: 'Financeiro',
  withdrawals: 'Retirada de sócios',
  refunds: 'Estornos',
  other_out: 'Outras saídas',
  transfer_out: 'Transferências enviadas'
} as const;
export type FlowKind = keyof typeof INFLOW_LABELS | keyof typeof OUTFLOW_LABELS;

export interface CashColumn {
  accountId: number | null;
  name: string;
  opening: number;
  flows: Record<FlowKind, number>;
  totalIn: number;
  totalOut: number;
  change: number;
  closing: number;
}

export interface ForecastDay {
  date: string;
  inflow: number;
  outflow: number;
  balance: number;
  events: Array<{ type: 'in' | 'out'; amount: number; label: string }>;
}

const toColumn = (row: Record<string, unknown>): CashColumn => {
  const flows = obj(row.flows);
  return {
    accountId: nOrNull(row.account_id),
    name: String(row.name ?? ''),
    opening: n(row.opening),
    flows: Object.fromEntries([...Object.keys(INFLOW_LABELS), ...Object.keys(OUTFLOW_LABELS)].map((kind) => [kind, n(flows[kind])])) as Record<FlowKind, number>,
    totalIn: n(row.total_in),
    totalOut: n(row.total_out),
    change: n(row.change),
    closing: n(row.closing)
  };
};

export const getCashOverview = async (month?: string) => {
  const data = await post('/finance/get_cash_overview', month ? { month } : {}, 'Falha ao carregar o caixa.');
  const commitments = obj(data?.commitments);
  const forecast = obj(data?.forecast);
  const runway = obj(data?.runway);
  const goals = obj(data?.goals);
  return {
    today: String(data?.today ?? ''),
    month: String(data?.month ?? ''),
    accounts: rows(data?.accounts).map(toColumn),
    consolidated: toColumn(obj(data?.consolidated)),
    history: rows(data?.history).map((row) => ({ month: String(row.month ?? ''), inflow: n(row.inflow), outflow: n(row.outflow), closing: n(row.closing) })),
    balance: n(data?.balance),
    commitments: {
      receivables: n(commitments.receivables),
      overdueReceivables: n(commitments.overdue_receivables),
      payables: n(commitments.payables),
      overduePayables: n(commitments.overdue_payables),
      after: n(commitments.after),
      horizon: String(commitments.horizon ?? '')
    },
    forecast: {
      days: rows(forecast.days).map(
        (row): ForecastDay => ({
          date: String(row.date ?? ''),
          inflow: n(row.inflow),
          outflow: n(row.outflow),
          balance: n(row.balance),
          events: rows(row.events).map((event) => ({ type: event.type === 'in' ? 'in' : 'out', amount: n(event.amount), label: String(event.label ?? '') }))
        })
      ),
      endBalance: n(forecast.end_balance),
      minBalance: n(forecast.min_balance),
      minDate: String(forecast.min_date ?? ''),
      negativeOn: textOrNull(forecast.negative_on),
      belowMinOn: textOrNull(forecast.below_min_on),
      shortfall: nOrNull(forecast.shortfall)
    },
    runway: { months: nOrNull(runway.months), avgNetOutflow: n(runway.avg_net_outflow), baseMonths: (Array.isArray(runway.base_months) ? runway.base_months : []).map(String) },
    goals: { cashMin: nOrNull(goals.cash_min), runwayMinMonths: nOrNull(goals.runway_min_months) }
  };
};

export type CashOverview = Awaited<ReturnType<typeof getCashOverview>>;

// ── Projeção (RN-84) ──────────────────────────────────────────────────────────

export interface ProjectionRow {
  month: string;
  revenue: number;
  deductions: number;
  taxes: number;
  cmv: number;
  variable: number;
  expenses: number;
  result: number;
  withdrawals: number;
  cash: number;
}

const toProjection = (value: unknown): ProjectionRow[] =>
  rows(value).map((row) => ({
    month: String(row.month ?? ''),
    revenue: n(row.revenue),
    deductions: n(row.deductions),
    taxes: n(row.taxes),
    cmv: n(row.cmv),
    variable: n(row.variable),
    expenses: n(row.expenses),
    result: n(row.result),
    withdrawals: n(row.withdrawals),
    cash: n(row.cash)
  }));

export const getProjection = async () => {
  const data = await post('/finance/get_projection', {}, 'Falha ao carregar a projeção.');
  const settings = obj(data?.settings);
  const base = obj(data?.base);
  const scenarios = obj(data?.scenarios);
  return {
    settings: { pessimisticPct: n(settings.pessimistic_pct), basePct: n(settings.base_pct), optimisticPct: n(settings.optimistic_pct) },
    base: {
      grossRevenue: n(base.gross_revenue),
      cmvRatio: n(base.cmv_ratio),
      taxesRatio: n(base.taxes_ratio),
      deductionsRatio: n(base.deductions_ratio),
      variableRatio: n(base.variable_ratio),
      months: (Array.isArray(base.months) ? base.months : []).map(String)
    },
    startCash: n(data?.start_cash),
    scenarios: { pessimistic: toProjection(scenarios.pessimistic), base: toProjection(scenarios.base), optimistic: toProjection(scenarios.optimistic) }
  };
};

export type Projection = Awaited<ReturnType<typeof getProjection>>;

export const saveProjectionSettings = async (settings: Projection['settings']) => {
  await post(
    '/finance/save_projection_settings',
    { pessimistic_pct: settings.pessimisticPct, base_pct: settings.basePct, optimistic_pct: settings.optimisticPct },
    'Falha ao salvar os cenários.'
  );
};

// ── Rentabilidade (RN-100, RN-101) ────────────────────────────────────────────

export interface ProfitLine {
  key: string;
  label: string;
  quantity: number;
  orders: number;
  revenue: number;
  refunds: number;
  discounts: number;
  taxes: number;
  cmv: number;
  contribution: number;
  marginPct: number | null;
  labelCost?: number;
  result?: number;
  soldOn?: string;
  paymentLabel?: string;
  /** Produtos do pedido (com marca, valor e custo) ou da marca. */
  products?: Array<{ label: string; quantity: number; brand?: string | null; value?: number; cmv?: number }>;
  /** Só em produtos. */
  brand?: string | null;
  unitCost?: number | null;
}

const toProfit = (row: Record<string, unknown>): ProfitLine => ({
  key: String(row.key ?? ''),
  label: String(row.label ?? ''),
  quantity: n(row.quantity),
  orders: n(row.orders),
  revenue: n(row.revenue),
  refunds: n(row.refunds),
  discounts: n(row.discounts),
  taxes: n(row.taxes),
  cmv: n(row.cmv),
  contribution: n(row.contribution),
  marginPct: nOrNull(row.margin_pct),
  labelCost: row.label_cost === undefined ? undefined : n(row.label_cost),
  result: row.result === undefined ? undefined : n(row.result),
  soldOn: textOrNull(row.sold_on) ?? undefined,
  paymentLabel: textOrNull(row.payment_label) ?? undefined,
  products: Array.isArray(row.products)
    ? rows(row.products).map((item) => ({
        label: String(item.label ?? ''),
        quantity: n(item.quantity),
        brand: textOrNull(item.brand),
        value: item.value === undefined ? undefined : n(item.value),
        cmv: item.cmv === undefined ? undefined : n(item.cmv)
      }))
    : undefined,
  brand: row.brand === undefined ? undefined : textOrNull(row.brand),
  unitCost: row.unit_cost === undefined ? undefined : nOrNull(row.unit_cost)
});

export const getProfitability = async (startDate: string, endDate: string) => {
  const data = await post('/finance/get_profitability', { start_date: startDate, end_date: endDate }, 'Falha ao carregar a rentabilidade.');
  return {
    totals: toProfit(obj(data?.totals)),
    products: rows(data?.products).map(toProfit),
    brands: rows(data?.brands).map(toProfit),
    payments: rows(data?.payments).map(toProfit),
    orders: rows(data?.orders).map(toProfit),
    ordersCount: n(data?.orders_count),
    dreGrossRevenue: n(data?.dre_gross_revenue)
  };
};

// ── Exportação para o contador (RN-120) ───────────────────────────────────────

export interface ExportRevenue {
  saleOrderId: number;
  paidOn: string;
  clientName: string | null;
  paymentLabel: string;
  gross: number;
  discount: number;
  refunded: boolean;
}

export interface ExportExpense {
  source: 'expense' | 'partner';
  id: number;
  description: string;
  category: string;
  competenceMonth: string;
  dueDate: string;
  amount: number;
  paidAmount: number;
  paidOn: string | null;
  accountName: string | null;
  counterparty: string | null;
  costType: string;
  attachments: number;
}

export const getAccountingExport = async (month: string) => {
  const data = await post('/finance/get_accounting_export', { month }, 'Falha ao montar a exportação.');
  return {
    month: String(data?.month ?? month),
    revenues: rows(data?.revenues).map(
      (row): ExportRevenue => ({
        saleOrderId: n(row.sale_order_id),
        paidOn: String(row.paid_on ?? ''),
        clientName: textOrNull(row.client_name),
        paymentLabel: String(row.payment_label ?? ''),
        gross: n(row.gross),
        discount: n(row.discount),
        refunded: row.refunded === true
      })
    ),
    expenses: rows(data?.expenses).map(
      (row): ExportExpense => ({
        source: row.source === 'partner' ? 'partner' : 'expense',
        id: n(row.id),
        description: String(row.description ?? ''),
        category: String(row.category ?? ''),
        competenceMonth: String(row.competence_month ?? ''),
        dueDate: String(row.due_date ?? ''),
        amount: n(row.amount),
        paidAmount: n(row.paid_amount),
        paidOn: textOrNull(row.paid_on),
        accountName: textOrNull(row.account_name),
        counterparty: textOrNull(row.counterparty),
        costType: String(row.cost_type ?? ''),
        attachments: n(row.attachments)
      })
    ),
    dre: data?.dre ? obj(data.dre) : null,
    attachments: n(data?.attachments)
  };
};

export type AccountingExport = Awaited<ReturnType<typeof getAccountingExport>>;

export const downloadAccountingAttachments = async (month: string) => {
  const data = await post('/finance/download_accounting_attachments', { month }, 'Falha ao baixar os comprovantes.');
  const bytes = Uint8Array.from(atob(String(data?.content_base64 ?? '')), (char) => char.charCodeAt(0));
  return { fileName: String(data?.file_name ?? `comprovantes-${month}.zip`), blob: new Blob([bytes], { type: 'application/zip' }) };
};

export const saveBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
