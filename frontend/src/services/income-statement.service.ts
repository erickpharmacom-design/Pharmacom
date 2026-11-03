import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export type TaxRateSource = 'month' | 'previous' | 'missing';

export interface IncomeStatementLines {
  grossRevenue: number;
  taxes: number;
  refunds: number;
  discounts: number;
  netRevenue: number;
  cmv: number;
  grossProfit: number;
  labelCosts: number;
  partnerPayments: number;
  operatingExpenses: number;
  operatingResult: number;
}

export interface IncomeStatementMonth extends IncomeStatementLines {
  /** "2026-10" */
  month: string;
  taxRatePct: number | null;
  taxRateSource: TaxRateSource;
}

export interface IncomeStatement {
  months: IncomeStatementMonth[];
  totals: IncomeStatementLines;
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

const readLines = (row: Record<string, unknown>): IncomeStatementLines => ({
  grossRevenue: n(row.gross_revenue),
  taxes: n(row.taxes),
  refunds: n(row.refunds),
  discounts: n(row.discounts),
  netRevenue: n(row.net_revenue),
  cmv: n(row.cmv),
  grossProfit: n(row.gross_profit),
  labelCosts: n(row.label_costs),
  partnerPayments: n(row.partner_payments),
  operatingExpenses: n(row.operating_expenses),
  operatingResult: n(row.operating_result),
});

const readSource = (value: unknown): TaxRateSource => (value === 'month' || value === 'previous' ? value : 'missing');

const readRates = (data: Record<string, unknown> | null): TaxRate[] =>
  (Array.isArray(data?.items) ? (data.items as Record<string, unknown>[]) : [])
    .filter((item) => typeof item.month === 'string')
    .map((item) => ({ month: String(item.month), ratePct: n(item.rate_pct) }));

/** DRE do período, mês a mês: receita líquida e resultado operacional. */
export const getIncomeStatement = async ({ startDate, endDate }: { startDate: string; endDate: string }): Promise<IncomeStatement> => {
  const data = await post('/dashboard/get_income_statement', { start_date: startDate, end_date: endDate }, 'Falha ao carregar a DRE.');
  const months = (Array.isArray(data?.months) ? (data.months as Record<string, unknown>[]) : []).map((row) => ({
    ...readLines(row),
    month: String(row.month ?? ''),
    taxRatePct: row.tax_rate_pct === null || row.tax_rate_pct === undefined ? null : n(row.tax_rate_pct),
    taxRateSource: readSource(row.tax_rate_source),
  }));
  const totals = data?.totals && typeof data.totals === 'object' ? (data.totals as Record<string, unknown>) : {};
  return { months, totals: readLines(totals) };
};

/** Alíquotas de impostos informadas, mês a mês. */
export const getTaxRates = async (): Promise<TaxRate[]> =>
  readRates(await post('/dashboard/get_tax_rates', {}, 'Falha ao carregar as alíquotas.'));

export const saveTaxRate = async ({ month, ratePct }: TaxRate): Promise<TaxRate[]> =>
  readRates(await post('/dashboard/save_tax_rate', { month, rate_pct: ratePct }, 'Falha ao salvar a alíquota.'));
