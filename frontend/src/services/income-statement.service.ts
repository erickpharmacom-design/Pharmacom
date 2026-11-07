import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export type TaxRateSource = 'month' | 'previous' | 'missing';
/** das: imposto lançado em Despesas; os demais: estimativa pela alíquota. */
export type TaxSource = 'das' | TaxRateSource;

export interface IncomeStatementLines {
  grossRevenue: number;
  refunds: number;
  discounts: number;
  taxes: number;
  netRevenue: number;
  cmv: number;
  cmvExtra: number;
  grossProfit: number;
  marketing: number;
  partnerPayments: number;
  commercial: number;
  operational: number;
  labelCosts: number;
  administrative: number;
  opex: number;
  ebitda: number;
  financial: number;
  result: number;
  variableExpenses: number;
  fixedExpenses: number;
  acquisitionCost: number;
  orders: number;
  newClients: number;
}

/** null = sem base para calcular (a tela mostra "—"). */
export interface IncomeIndicators {
  grossMarginPct: number | null;
  ebitdaMarginPct: number | null;
  resultMarginPct: number | null;
  contributionMarginPct: number | null;
  breakEven: number | null;
  mer: number | null;
  cac: number | null;
  avgTicket: number | null;
}

export interface IncomeStatementMonth extends IncomeStatementLines, IncomeIndicators {
  /** "2026-10" */
  month: string;
  taxRatePct: number | null;
  taxRateSource: TaxRateSource;
  taxSource: TaxSource;
}

export interface IncomeStatement {
  months: IncomeStatementMonth[];
  totals: IncomeStatementLines & IncomeIndicators;
}

export interface TaxRate {
  /** "2026-10" */
  month: string;
  ratePct: number;
}

const post = async (path: string, body: unknown, fallbackError: string) => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || fallbackError);
  return data;
};

const n = (value: unknown) => Number(value ?? 0) || 0;

const nOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));

const readLines = (row: Record<string, unknown>): IncomeStatementLines & IncomeIndicators => ({
  grossRevenue: n(row.gross_revenue),
  refunds: n(row.refunds),
  discounts: n(row.discounts),
  taxes: n(row.taxes),
  netRevenue: n(row.net_revenue),
  cmv: n(row.cmv),
  cmvExtra: n(row.cmv_extra),
  grossProfit: n(row.gross_profit),
  marketing: n(row.marketing),
  partnerPayments: n(row.partner_payments),
  commercial: n(row.commercial),
  operational: n(row.operational),
  labelCosts: n(row.label_costs),
  administrative: n(row.administrative),
  opex: n(row.opex),
  ebitda: n(row.ebitda),
  financial: n(row.financial),
  result: n(row.result),
  variableExpenses: n(row.variable_expenses),
  fixedExpenses: n(row.fixed_expenses),
  acquisitionCost: n(row.acquisition_cost),
  orders: n(row.orders),
  newClients: n(row.new_clients),
  grossMarginPct: nOrNull(row.gross_margin_pct),
  ebitdaMarginPct: nOrNull(row.ebitda_margin_pct),
  resultMarginPct: nOrNull(row.result_margin_pct),
  contributionMarginPct: nOrNull(row.contribution_margin_pct),
  breakEven: nOrNull(row.break_even),
  mer: nOrNull(row.mer),
  cac: nOrNull(row.cac),
  avgTicket: nOrNull(row.avg_ticket),
});

const readSource = (value: unknown): TaxRateSource => (value === 'month' || value === 'previous' ? value : 'missing');

const readRates = (data: Record<string, unknown> | null): TaxRate[] =>
  (Array.isArray(data?.items) ? (data.items as Record<string, unknown>[]) : [])
    .filter((item) => typeof item.month === 'string')
    .map((item) => ({ month: String(item.month), ratePct: n(item.rate_pct) }));

/** DRE gerencial do período, mês a mês, até o resultado e os indicadores (RN-70 a RN-73). */
export const getIncomeStatement = async ({ startDate, endDate }: { startDate: string; endDate: string }): Promise<IncomeStatement> => {
  const data = await post('/dashboard/get_income_statement', { start_date: startDate, end_date: endDate }, 'Falha ao carregar a DRE.');
  const months = (Array.isArray(data?.months) ? (data.months as Record<string, unknown>[]) : []).map((row) => ({
    ...readLines(row),
    month: String(row.month ?? ''),
    taxRatePct: row.tax_rate_pct === null || row.tax_rate_pct === undefined ? null : n(row.tax_rate_pct),
    taxRateSource: readSource(row.tax_rate_source),
    taxSource: row.tax_source === 'das' ? ('das' as const) : readSource(row.tax_rate_source),
  }));
  const totals = data?.totals && typeof data.totals === 'object' ? (data.totals as Record<string, unknown>) : {};
  return { months, totals: readLines(totals) };
};

/** Alíquotas de impostos informadas, mês a mês. */
export const getTaxRates = async (): Promise<TaxRate[]> =>
  readRates(await post('/dashboard/get_tax_rates', {}, 'Falha ao carregar as alíquotas.'));

export const saveTaxRate = async ({ month, ratePct }: TaxRate): Promise<TaxRate[]> =>
  readRates(await post('/dashboard/save_tax_rate', { month, rate_pct: ratePct }, 'Falha ao salvar a alíquota.'));
