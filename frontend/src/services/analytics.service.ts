import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';
import { normalizeProfileType, type PartnerProfileType } from './athletes.service';

// ─── Resultado e CAC por parceiro ─────────────────────────────────────────────

export interface PartnerResultTotals {
  revenue: number;
  cmv: number;
  cost: number;
  /** Receita − CMV − custo do parceiro. */
  result: number;
  newClients: number;
  /** Resultado ÷ custo (%); null sem custo no período. */
  returnPct: number | null;
  /** Custo ÷ clientes novos; null sem custo ou sem cliente novo. */
  cac: number | null;
}

export interface PartnerResult extends PartnerResultTotals {
  partnerId: string;
  name: string;
  profileType: PartnerProfileType;
  isActive: boolean;
  sales: number;
  costCash: number;
  costProducts: number;
}

export interface PartnerResults {
  partners: PartnerResult[];
  totals: PartnerResultTotals;
}

// ─── Clientes (RFM) ───────────────────────────────────────────────────────────

export type RfmSegment = 'loyal' | 'promising' | 'new' | 'at_risk' | 'lost';

export interface CustomerRfm {
  clientId: number;
  name: string;
  phone: string | null;
  orders: number;
  revenue: number;
  profit: number;
  firstPurchase: string;
  lastPurchase: string;
  daysSinceLast: number;
  r: number;
  f: number;
  m: number;
  segment: RfmSegment;
}

export interface CustomerSegments {
  clients: number;
  segments: { segment: RfmSegment; clients: number; revenue: number; profit: number }[];
  atRisk: CustomerRfm[];
}

// ─── Curva ABC ────────────────────────────────────────────────────────────────

export type AbcClass = 'A' | 'B' | 'C';

export interface AbcProduct {
  productId: number;
  name: string;
  brand: string | null;
  units: number;
  revenue: number;
  sharePct: number;
  cumulativePct: number;
  abc: AbcClass;
}

export interface AbcCurve {
  startDate: string;
  endDate: string;
  revenue: number;
  products: AbcProduct[];
  classes: { abc: AbcClass; products: number; revenue: number; sharePct: number }[];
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
const nOrNull = (value: unknown) => (value === null || value === undefined ? null : n(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const obj = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

const readTotals = (row: Record<string, unknown>): PartnerResultTotals => ({
  revenue: n(row.revenue),
  cmv: n(row.cmv),
  cost: n(row.cost),
  result: n(row.result),
  newClients: n(row.new_clients),
  returnPct: nOrNull(row.return_pct),
  cac: nOrNull(row.cac),
});

export const getPartnerResults = async ({ startDate, endDate }: { startDate: string; endDate: string }): Promise<PartnerResults> => {
  const data = await post('/dashboard/get_partner_results', { start_date: startDate, end_date: endDate }, 'Falha ao carregar o resultado dos parceiros.');
  return {
    partners: rows(data?.partners).map((row) => ({
      ...readTotals(row),
      partnerId: String(row.partner_id ?? ''),
      name: String(row.name ?? ''),
      profileType: normalizeProfileType(row.profile_type),
      isActive: row.is_active !== false,
      sales: n(row.sales),
      costCash: n(row.cost_cash),
      costProducts: n(row.cost_products),
    })),
    totals: readTotals(obj(data?.totals)),
  };
};

export const getCustomerSegments = async (): Promise<CustomerSegments> => {
  const data = await post('/dashboard/get_customer_segments', {}, 'Falha ao carregar a classificação de clientes.');
  return {
    clients: n(data?.clients),
    segments: rows(data?.segments).map((row) => ({
      segment: String(row.segment) as RfmSegment,
      clients: n(row.clients),
      revenue: n(row.revenue),
      profit: n(row.profit),
    })),
    atRisk: rows(data?.at_risk).map((row) => ({
      clientId: n(row.client_id),
      name: String(row.name ?? ''),
      phone: row.phone ? String(row.phone) : null,
      orders: n(row.orders),
      revenue: n(row.revenue),
      profit: n(row.profit),
      firstPurchase: String(row.first_purchase ?? ''),
      lastPurchase: String(row.last_purchase ?? ''),
      daysSinceLast: n(row.days_since_last),
      r: n(row.r),
      f: n(row.f),
      m: n(row.m),
      segment: String(row.segment) as RfmSegment,
    })),
  };
};

export const getAbcCurve = async (): Promise<AbcCurve> => {
  const data = await post('/dashboard/get_abc_curve', {}, 'Falha ao carregar a curva ABC.');
  return {
    startDate: String(data?.start_date ?? ''),
    endDate: String(data?.end_date ?? ''),
    revenue: n(data?.revenue),
    products: rows(data?.products).map((row) => ({
      productId: n(row.product_id),
      name: String(row.name ?? ''),
      brand: row.brand ? String(row.brand) : null,
      units: n(row.units),
      revenue: n(row.revenue),
      sharePct: n(row.share_pct),
      cumulativePct: n(row.cumulative_pct),
      abc: String(row.abc) as AbcClass,
    })),
    classes: rows(data?.classes).map((row) => ({
      abc: String(row.abc) as AbcClass,
      products: n(row.products),
      revenue: n(row.revenue),
      sharePct: n(row.share_pct),
    })),
  };
};
