import { purchaseOrders, saleOrders } from '@/mocks/orders';
import { PurchaseOrder, SaleOrder } from '@/types/domain';
import {
  backendClientId,
  websiteBackendHost,
  getAccessToken,
  getErrorMessage,
  fetchWithAuth,
  parseNumberSafe
} from '@/lib/api';
import { freshHeaders } from '@/lib/freshRequests';
import { clampPercentage } from '@/utils/profitability';
import { findTrackingValue, getExplicitDiscountSource, resolveOrderDiscount } from '@/utils/orderNormalization';

const dashboardHeaders = (accessToken: string): Record<string, string> => ({
  Authorization: `Bearer ${accessToken}`,
  client_id: backendClientId as string,
  'Content-Type': 'application/json',
  ...freshHeaders()
});

// As URLs vêm de fora (Melhor Envio): só https e escapadas para o atributo HTML.
const escapeLabelUrl = (value: string): string => {
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('URL de etiqueta inválida.');
  return url.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
};

const buildLabelPageUrl = (rawFrente: string, rawVerso: string): string => {
  const frente = escapeLabelUrl(rawFrente);
  const verso = escapeLabelUrl(rawVerso);
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Etiqueta</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: sans-serif; background: #0f172a; display: flex; flex-direction: column; height: 100vh; }
  .toolbar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: #1e293b; border-bottom: 1px solid #334155; flex-shrink: 0; }
  .toolbar button { padding: 6px 18px; background: #3b82f6; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 600; }
  .toolbar button:hover { background: #2563eb; }
  .toolbar span { font-size: 12px; color: #64748b; }
  .pages { display: grid; grid-template-columns: 1fr 1fr; flex: 1; gap: 1px; background: #334155; }
  .page-wrap { display: flex; flex-direction: column; background: #0f172a; }
  .page-label { padding: 5px 12px; font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; background: #1e293b; flex-shrink: 0; }
  iframe { width: 100%; flex: 1; border: none; }
  @media print { body { display: none; } }
</style>
</head>
<body>
<div class="toolbar">
  <button onclick="document.querySelectorAll('iframe').forEach(function (f) { window.open(f.src, '_blank'); })">Imprimir</button>
  <span>Clique em Imprimir para abrir cada página</span>
</div>
<div class="pages">
  <div class="page-wrap">
    <div class="page-label">Frente</div>
    <iframe src="${frente}"></iframe>
  </div>
  <div class="page-wrap">
    <div class="page-label">Verso</div>
    <iframe src="${verso}"></iframe>
  </div>
</div>
</body>
</html>`;
  const blob = new Blob([html], { type: 'text/html' });
  return URL.createObjectURL(blob);
};

export const getSaleOrders = async (): Promise<SaleOrder[]> => saleOrders;
export const getPurchaseOrders = async (): Promise<PurchaseOrder[]> => purchaseOrders;

export interface SaleOrderProduct {
  name: string;
  brand: string;
  price: number;
  quantity: number;
  subtotal: number;
  image_url: string;
  product_id: number;
}

export interface SaleOrderRecord {
  sale_order_id: number;
  created_at: string;
  client_id: number;
  client_name: string;
  client_phone: string;
  seller_id: string | null;
  seller_name: string | null;
  order_status: string;
  subtotal: number;
  discount: number;
  shipping_value: number;
  payment_fee_value: number;
  total_amount: number;
  include_insurance: boolean;
  insurance_value: number;
  payment_type: string;
  payment_status: string;
  paid_at: string | null;
  order_tracking_code: string | null;
  order_tracking_status: string | null;
  label_printed_at: string | null;
  items_count: number;
  products: SaleOrderProduct[];
}

const getNonEmptyText = (...values: unknown[]): string | null => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }

  return null;
};

const getRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

interface OrderSeller {
  id: string | null;
  name: string | null;
}

export interface OrderSellerRecord extends OrderSeller {
  orderId: number;
}

const getOrdersWithSellers = (data: unknown): Record<string, unknown>[] | null => {
  const source = getRecord(data);
  if (!source) return null;
  if (Array.isArray(source.orders)) return source.orders as Record<string, unknown>[];

  const body = getRecord(source.body);
  if (body && Array.isArray(body.orders)) return body.orders as Record<string, unknown>[];

  return null;
};

const mapOrderSellers = (rows: Record<string, unknown>[]): Map<number, OrderSeller> => {
  const sellersByOrderId = new Map<number, OrderSeller>();

  rows.forEach((row) => {
    const orderId = parseNumberSafe(row.id ?? row.sale_order_id);
    if (orderId <= 0) return;

    const seller = getRecord(row.seller);
    sellersByOrderId.set(orderId, {
      id: seller?.id == null ? null : String(seller.id),
      name: getNonEmptyText(seller?.name)
    });
  });

  return sellersByOrderId;
};

export const getOrderSellers = async ({
  startDate,
  endDate
}: {
  startDate: string;
  endDate: string;
}): Promise<OrderSellerRecord[]> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/get_orders_with_sellers`, {
    method: 'POST',
    headers: dashboardHeaders(accessToken),
    body: JSON.stringify({ start_date: startDate, end_date: endDate })
  });
  const data = (await response.json().catch(() => null)) as unknown;
  const rows = getOrdersWithSellers(data);

  if (!response.ok || !rows) {
    throw new Error(getErrorMessage(data) || 'Falha ao identificar os responsáveis dos pedidos.');
  }

  return [...mapOrderSellers(rows).entries()].map(([orderId, seller]) => ({
    orderId,
    ...seller
  }));
};

export const getSalesOrders = async ({
  startDate,
  endDate,
  search
}: {
  startDate: string;
  endDate: string;
  search?: string;
}): Promise<SaleOrderRecord[]> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const periodBody = { start_date: startDate, end_date: endDate };
  const salesBody: Record<string, unknown> = { ...periodBody };
  if (search?.trim()) salesBody.search = search.trim();
  const requestHeaders = dashboardHeaders(accessToken);

  const [response, sellersResponse] = await Promise.all([
    fetchWithAuth(`${websiteBackendHost}/orders/get_sales`, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(salesBody)
    }),
    fetchWithAuth(`${websiteBackendHost}/orders/get_orders_with_sellers`, {
      method: 'POST',
      headers: requestHeaders,
      body: JSON.stringify(periodBody)
    })
  ]);
  const [data, sellersData] = await Promise.all([
    response.json().catch(() => null) as Promise<unknown>,
    sellersResponse.json().catch(() => null) as Promise<unknown>
  ]);
  const list = Array.isArray(data) ? data : null;
  const ordersWithSellers = getOrdersWithSellers(sellersData);

  if (!response.ok || !list) {
    throw new Error(getErrorMessage(data) || 'Falha ao buscar pedidos.');
  }
  if (!sellersResponse.ok || !ordersWithSellers) {
    throw new Error(getErrorMessage(sellersData) || 'Falha ao identificar os vendedores dos pedidos.');
  }

  const sellersByOrderId = mapOrderSellers(ordersWithSellers);

  return list.map((item: Record<string, unknown>) => {
    const orderId = parseNumberSafe(item.sale_order_id ?? item.id);
    const orderSeller = sellersByOrderId.get(orderId);
    const trackingCode = findTrackingValue(item.order_tracking_code ?? item.tracking_code ?? item.trackingCode ?? item.tracking, [
      'order_tracking_code', 'tracking_code', 'trackingCode', 'trackingNumber', 'tracking_number'
    ]);
    const trackingStatus = findTrackingValue(item.order_tracking_status ?? item.tracking_status ?? item.trackingStatus ?? item.tracking, [
      'order_tracking_status', 'tracking_status', 'trackingStatus'
    ]);

    const subtotal = parseNumberSafe(item.subtotal);
    const shippingValue = parseNumberSafe(item.shipping_value);
    const insuranceValue = parseNumberSafe(item.insurance_value);
    const paymentFeeValue = parseNumberSafe(item.payment_fee_value);
    const totalAmount = parseNumberSafe(item.total_amount);
    const explicitDiscountSource = getExplicitDiscountSource(item);
    const discount = resolveOrderDiscount({
      explicitDiscount: explicitDiscountSource === null || explicitDiscountSource === undefined
        ? null
        : parseNumberSafe(explicitDiscountSource),
      subtotal,
      shippingValue,
      insuranceValue,
      paymentFeeValue,
      totalAmount,
    });

    return {
      sale_order_id: orderId,
      created_at: item.created_at as string,
      client_id: parseNumberSafe(item.client_id ?? item.contact_id ?? getRecord(item.client)?.id),
      client_name: (item.client_name ?? item.full_name) as string,
      client_phone: (item.client_phone ?? item.phone) as string,
      seller_id: orderSeller?.id ?? null,
      seller_name: orderSeller?.name ?? null,
      order_status: (item.order_status ?? item.status) as string,
      subtotal,
      discount,
      shipping_value: shippingValue,
      payment_fee_value: paymentFeeValue,
      total_amount: totalAmount,
      include_insurance: (item.include_insurance ?? false) as boolean,
      insurance_value: insuranceValue,
      payment_type: item.payment_type as string,
      payment_status: item.payment_status as string,
      paid_at: item.paid_at as string | null,
      order_tracking_code: trackingCode as string | null,
      order_tracking_status: trackingStatus as string | null,
      label_printed_at: item.label_printed_at as string | null,
      items_count: item.items_count as number,
      products: (item.products ?? []) as SaleOrderRecord['products'],
    };
  });
};

export const getLabelUrl = async (saleOrderId: number): Promise<string> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/get_label`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sale_order_id: saleOrderId }),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao buscar etiqueta.');

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (typeof obj.frente === 'string' && typeof obj.verso === 'string') {
      return buildLabelPageUrl(obj.frente, obj.verso);
    }
    if (typeof obj.frente === 'string') return obj.frente;
    if (typeof obj.verso === 'string') return obj.verso;
  }

  const url = Array.isArray(data) ? data[0] : (data as Record<string, unknown>)?.url;
  if (typeof url !== 'string') throw new Error('URL da etiqueta não encontrada.');
  return url;
};

export const toggleLabelPrinted = async (saleOrderId: number): Promise<string | null> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/toggle_label_printed`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sale_order_id: saleOrderId }),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao atualizar status de impressão.');

  const result = data as Record<string, unknown>;
  return typeof result.label_printed_at === 'string' ? result.label_printed_at : null;
};

// ─── Reenviar etiqueta ao Melhor Envio ───────────────────────────────────────

/** Pedido pago, com frete e ainda sem rastreio: a etiqueta pode ter falhado (ex.: sem saldo no Melhor Envio). */
export const canRetryLabel = (order: Pick<SaleOrderRecord, 'payment_status' | 'shipping_value' | 'order_tracking_status' | 'order_tracking_code'>) =>
  order.payment_status === 'paid'
  && ((order.shipping_value ?? 0) > 0 || Boolean(order.order_tracking_status))
  && !order.order_tracking_code;

export interface RetryLabelResult {
  message: string;
  /** Motivo da falha anterior, quando a etiqueta tinha falhado. */
  lastError: string | null;
}

export const retryLabel = async (saleOrderId: number): Promise<RetryLabelResult> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/retry_label`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sale_order_id: saleOrderId }),
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Não foi possível reenviar a etiqueta.');
  return {
    message: typeof data?.message === 'string' ? data.message : 'Etiqueta reenviada ao Melhor Envio.',
    lastError: typeof data?.last_error === 'string' ? data.last_error : null,
  };
};

// ─── Saldo do Melhor Envio ───────────────────────────────────────────────────

export interface MelhorEnvioBalance {
  balance: number;
  /** Fretes comprados e ainda reservados, quando o Melhor Envio informa. */
  reserved: number | null;
  debts: number | null;
}

const optionalAmount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export const getMelhorEnvioBalance = async (): Promise<MelhorEnvioBalance> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/melhor_envio/get_balance`, {
    method: 'POST',
    headers: dashboardHeaders(accessToken),
    body: '{}',
  });

  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao consultar o saldo do Melhor Envio.');
  const balance = optionalAmount(data?.balance);
  if (balance === null) throw new Error('Resposta sem saldo.');
  return { balance, reserved: optionalAmount(data?.reserved), debts: optionalAmount(data?.debts) };
};

// ─── Scoreboard (placar mês atual vs mês anterior) ────────────────────────────

export interface ScoreboardMonthStats {
  revenue: number;
  orders: number;
  avg_ticket: number;
  units: number;
  unique_clients: number;
  new_clients: number;
  shipping_total: number;
  insurance_total: number;
  pix_revenue: number;
  card_revenue: number;
  cash_revenue: number;
}

export interface ScoreboardDailyPoint {
  day: number;
  date: string;
  revenue: number;
  orders: number;
  cumulative_revenue: number;
}

export interface ScoreboardTopProduct {
  product_id: number;
  name: string;
  brand: string | null;
  image_url: string | null;
  units: number;
  revenue: number;
}

export interface ScoreboardTopClient {
  client_id: number;
  client_name: string;
  orders: number;
  revenue: number;
}

export interface ScoreboardMonthlyGoal {
  id: number | null;
  notes: string | null;
  goal_month: string;
  gap_to_goal: number;
  goal_beaten: boolean;
  orders_goal: number | null;
  revenue_goal: number;
  progress_revenue_pct: number | null;
  daily_pace_needed_to_goal: number;
}

export interface SalesScoreboardData {
  reference: {
    date: string;
    day_of_month: number;
    days_in_month: number;
    days_remaining: number;
    current_month: string;
    previous_month: string;
  };
  current_month: ScoreboardMonthStats;
  previous_month: ScoreboardMonthStats;
  previous_month_same_day: { revenue: number; orders: number };
  comparison: {
    same_day_revenue_change_pct: number | null;
    same_day_orders_change_pct: number | null;
    full_month_revenue_change_pct: number | null;
    gap_to_beat_previous_month: number;
    previous_month_beaten: boolean;
    pct_of_previous_month: number | null;
  };
  projection: {
    run_rate_revenue: number;
    daily_pace_needed_to_beat_previous: number;
  };
  records: {
    best_day: { date: string; revenue: number; orders: number } | null;
    best_month: { month: string; revenue: number; orders: number } | null;
    largest_order: { sale_order_id: number; client_name: string; revenue: number; date: string } | null;
  };
  monthly_goal: ScoreboardMonthlyGoal;
  streak_days: number;
  daily_series: { current: ScoreboardDailyPoint[]; previous: ScoreboardDailyPoint[] };
  top_products: ScoreboardTopProduct[];
  top_clients: ScoreboardTopClient[];
}

const pctOrNull = (value: unknown): number | null =>
  value === null || value === undefined ? null : parseNumberSafe(value);

const nullableNumber = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : parseNumberSafe(value);

const normalizeMonthStats = (raw: Record<string, unknown> | undefined): ScoreboardMonthStats => ({
  revenue: parseNumberSafe(raw?.revenue),
  orders: parseNumberSafe(raw?.orders),
  avg_ticket: parseNumberSafe(raw?.avg_ticket),
  units: parseNumberSafe(raw?.units),
  unique_clients: parseNumberSafe(raw?.unique_clients),
  new_clients: parseNumberSafe(raw?.new_clients),
  shipping_total: parseNumberSafe(raw?.shipping_total),
  insurance_total: parseNumberSafe(raw?.insurance_total),
  pix_revenue: parseNumberSafe(raw?.pix_revenue),
  card_revenue: parseNumberSafe(raw?.card_revenue),
  cash_revenue: parseNumberSafe(raw?.cash_revenue),
});

const normalizeDailySeries = (raw: unknown): ScoreboardDailyPoint[] =>
  Array.isArray(raw)
    ? raw.map((p: Record<string, unknown>) => ({
        day: parseNumberSafe(p.day),
        date: String(p.date ?? ''),
        revenue: parseNumberSafe(p.revenue),
        orders: parseNumberSafe(p.orders),
        cumulative_revenue: parseNumberSafe(p.cumulative_revenue),
      }))
    : [];

const localIsoDate = (): string => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};

const normalizeMonthlyGoal = (raw: Record<string, unknown> | undefined): ScoreboardMonthlyGoal => {
  return {
    id: nullableNumber(raw?.id),
    notes: typeof raw?.notes === 'string' ? raw.notes : null,
    goal_month: String(raw?.goal_month ?? ''),
    gap_to_goal: parseNumberSafe(raw?.gap_to_goal),
    goal_beaten: raw?.goal_beaten === true,
    orders_goal: nullableNumber(raw?.orders_goal),
    revenue_goal: parseNumberSafe(raw?.revenue_goal),
    progress_revenue_pct: pctOrNull(raw?.progress_revenue_pct),
    daily_pace_needed_to_goal: parseNumberSafe(raw?.daily_pace_needed_to_goal),
  };
};

export const getSalesScoreboard = async (): Promise<SalesScoreboardData> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/get_scoreboard`, {
    method: 'POST',
    headers: dashboardHeaders(accessToken),
    body: JSON.stringify({ reference_date: localIsoDate() }),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao carregar o placar.');

  // desembrulha formatos comuns: objeto direto, {payload:[...]}, [{get_sales_scoreboard:{...}}]
  const unwrap = (value: unknown): Record<string, unknown> | null => {
    if (!value || typeof value !== 'object') return null;
    if (Array.isArray(value)) return unwrap(value[0]);
    const obj = value as Record<string, unknown>;
    if ('reference' in obj) return obj;
    if ('payload' in obj) return unwrap(obj.payload);
    if ('get_sales_scoreboard' in obj) return unwrap(obj.get_sales_scoreboard);
    if ('data' in obj) return unwrap(obj.data);
    return null;
  };

  const raw = unwrap(data);
  if (!raw) throw new Error('Resposta do placar em formato inesperado.');

  const reference = (raw.reference ?? {}) as Record<string, unknown>;
  const comparison = (raw.comparison ?? {}) as Record<string, unknown>;
  const projection = (raw.projection ?? {}) as Record<string, unknown>;
  const records = (raw.records ?? {}) as Record<string, unknown>;
  const monthlyGoalRaw = (raw.monthly_goal ?? {}) as Record<string, unknown>;
  const prevSameDay = (raw.previous_month_same_day ?? {}) as Record<string, unknown>;
  const dailySeries = (raw.daily_series ?? {}) as Record<string, unknown>;

  const normalizeRecord = <T>(value: unknown, map: (r: Record<string, unknown>) => T): T | null =>
    value && typeof value === 'object' ? map(value as Record<string, unknown>) : null;

  const normalizedReference = {
    date: String(reference.date ?? ''),
    day_of_month: parseNumberSafe(reference.day_of_month),
    days_in_month: parseNumberSafe(reference.days_in_month),
    days_remaining: parseNumberSafe(reference.days_remaining),
    current_month: String(reference.current_month ?? ''),
    previous_month: String(reference.previous_month ?? ''),
  };

  const currentMonth = normalizeMonthStats(raw.current_month as Record<string, unknown>);
  const previousMonth = normalizeMonthStats(raw.previous_month as Record<string, unknown>);

  return {
    reference: normalizedReference,
    current_month: currentMonth,
    previous_month: previousMonth,
    previous_month_same_day: {
      revenue: parseNumberSafe(prevSameDay.revenue),
      orders: parseNumberSafe(prevSameDay.orders),
    },
    comparison: {
      same_day_revenue_change_pct: pctOrNull(comparison.same_day_revenue_change_pct),
      same_day_orders_change_pct: pctOrNull(comparison.same_day_orders_change_pct),
      full_month_revenue_change_pct: pctOrNull(comparison.full_month_revenue_change_pct),
      gap_to_beat_previous_month: parseNumberSafe(comparison.gap_to_beat_previous_month),
      previous_month_beaten: comparison.previous_month_beaten === true,
      pct_of_previous_month: pctOrNull(comparison.pct_of_previous_month),
    },
    projection: {
      run_rate_revenue: parseNumberSafe(projection.run_rate_revenue),
      daily_pace_needed_to_beat_previous: parseNumberSafe(projection.daily_pace_needed_to_beat_previous),
    },
    records: {
      best_day: normalizeRecord(records.best_day, (r) => ({
        date: String(r.date ?? ''),
        revenue: parseNumberSafe(r.revenue),
        orders: parseNumberSafe(r.orders),
      })),
      best_month: normalizeRecord(records.best_month, (r) => ({
        month: String(r.month ?? ''),
        revenue: parseNumberSafe(r.revenue),
        orders: parseNumberSafe(r.orders),
      })),
      largest_order: normalizeRecord(records.largest_order, (r) => ({
        sale_order_id: parseNumberSafe(r.sale_order_id),
        client_name: String(r.client_name ?? ''),
        revenue: parseNumberSafe(r.revenue),
        date: String(r.date ?? ''),
      })),
    },
    monthly_goal: normalizeMonthlyGoal(monthlyGoalRaw),
    streak_days: parseNumberSafe(raw.streak_days),
    daily_series: {
      current: normalizeDailySeries(dailySeries.current),
      previous: normalizeDailySeries(dailySeries.previous),
    },
    top_products: Array.isArray(raw.top_products)
      ? (raw.top_products as Record<string, unknown>[]).map((p) => ({
          product_id: parseNumberSafe(p.product_id),
          name: String(p.name ?? ''),
          brand: typeof p.brand === 'string' ? p.brand : null,
          image_url: typeof p.image_url === 'string' ? p.image_url : null,
          units: parseNumberSafe(p.units),
          revenue: parseNumberSafe(p.revenue),
        }))
      : [],
    top_clients: Array.isArray(raw.top_clients)
      ? (raw.top_clients as Record<string, unknown>[]).map((c) => ({
          client_id: parseNumberSafe(c.client_id),
          client_name: String(c.client_name ?? ''),
          orders: parseNumberSafe(c.orders),
          revenue: parseNumberSafe(c.revenue),
        }))
      : [],
  };
};

// ─── Indicadores CRM (visão histórica mês a mês + geo + logística) ────────────

export interface CrmMonthlyPoint {
  month: string;
  revenue: number;
  orders: number;
  avg_ticket: number;
  units: number;
  unique_clients: number;
  new_clients: number;
  returning_clients: number;
  new_clients_revenue: number;
  returning_clients_revenue: number;
  new_clients_orders: number;
  returning_clients_orders: number;
  shipping_total: number;
  shipping_per_order: number;
  insurance_total: number;
  pix_revenue: number;
  card_revenue: number;
  discounts_total: number;
  net_revenue: number;
  cmv: number;
  gross_margin_value: number;
  gross_margin_pct: number | null;
  growth_pct: number | null;
}

export interface CrmGeoState {
  uf: string;
  revenue: number;
  orders: number;
  clients: number;
  avg_ticket: number;
}

export interface CrmGeoCity extends CrmGeoState {
  city: string;
}

export interface CrmLogisticsState {
  uf: string;
  delivered_orders: number;
  avg_delivery_days: number;
}

export interface CrmStockItem {
  product_id: number;
  name: string;
  brand: string | null;
  stock: number;
  minimum_stock: number;
  units_30d: number;
  daily_avg: number;
  coverage_days: number | null;
}

export interface CrmIndicatorsData {
  generated_at: string;
  period: { start_date: string | null; end_date: string | null };
  totals: {
    revenue: number;
    orders: number;
    avg_ticket: number;
    units: number;
    unique_clients: number;
    shipping_total: number;
    insurance_total: number;
    product_revenue: number;
    discounts_total: number;
    net_revenue: number;
    cmv_total: number;
    gross_margin_value: number;
    gross_margin_pct: number | null;
    first_sale_date: string;
    last_sale_date: string;
  };
  monthly_series: CrmMonthlyPoint[];
  geo: { by_state: CrmGeoState[]; by_city: CrmGeoCity[] };
  logistics: {
    shipped_orders: number;
    delivered_orders: number;
    avg_delivery_days: number | null;
    by_state: CrmLogisticsState[];
  };
  payments_quality: {
    total_transactions: number;
    paid: number;
    pending: number;
    refunded: number;
    disputed: number;
    chargeback_rate_pct: number | null;
    refund_rate_pct: number | null;
  };
  crm: {
    clients_with_purchase: number;
    repeat_clients: number;
    repurchase_rate_pct: number | null;
    purchase_frequency: number | null;
    avg_ltv: number | null;
    avg_days_between_purchases: number | null;
  };
  stock: {
    products_in_stock: number;
    total_units: number;
    below_minimum: number;
    out_of_stock_selling: number;
    critical: CrmStockItem[];
  };
}

export const getCrmIndicators = async ({
  startDate,
  endDate,
}: { startDate?: string; endDate?: string } = {}): Promise<CrmIndicatorsData> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const body: Record<string, unknown> = {};
  if (startDate) body.start_date = startDate;
  if (endDate) body.end_date = endDate;

  const response = await fetchWithAuth(`${websiteBackendHost}/dashboard/get_crm_indicators`, {
    method: 'POST',
    headers: dashboardHeaders(accessToken),
    body: JSON.stringify(body),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao carregar os indicadores.');

  // desembrulha formatos comuns: objeto direto, {payload:[...]}, [{get_crm_indicators:{...}}]
  const unwrap = (value: unknown): Record<string, unknown> | null => {
    if (!value || typeof value !== 'object') return null;
    if (Array.isArray(value)) return unwrap(value[0]);
    const obj = value as Record<string, unknown>;
    if ('totals' in obj) return obj;
    if ('payload' in obj) return unwrap(obj.payload);
    if ('get_crm_indicators' in obj) return unwrap(obj.get_crm_indicators);
    if ('data' in obj) return unwrap(obj.data);
    return null;
  };

  const raw = unwrap(data);
  if (!raw) throw new Error('Resposta dos indicadores em formato inesperado.');

  const totals = (raw.totals ?? {}) as Record<string, unknown>;
  const geo = (raw.geo ?? {}) as Record<string, unknown>;
  const logistics = (raw.logistics ?? {}) as Record<string, unknown>;
  const payments = (raw.payments_quality ?? {}) as Record<string, unknown>;
  const crm = (raw.crm ?? {}) as Record<string, unknown>;
  const stock = (raw.stock ?? {}) as Record<string, unknown>;

  const mapGeoState = (value: unknown): CrmGeoState[] =>
    Array.isArray(value)
      ? (value as Record<string, unknown>[]).map((g) => ({
          uf: String(g.uf ?? '—'),
          revenue: parseNumberSafe(g.revenue),
          orders: parseNumberSafe(g.orders),
          clients: parseNumberSafe(g.clients),
          avg_ticket: parseNumberSafe(g.avg_ticket),
        }))
      : [];

  const period = (raw.period ?? {}) as Record<string, unknown>;

  return {
    generated_at: String(raw.generated_at ?? ''),
    period: {
      start_date: typeof period.start_date === 'string' ? period.start_date : null,
      end_date: typeof period.end_date === 'string' ? period.end_date : null,
    },
    totals: {
      revenue: parseNumberSafe(totals.revenue),
      orders: parseNumberSafe(totals.orders),
      avg_ticket: parseNumberSafe(totals.avg_ticket),
      units: parseNumberSafe(totals.units),
      unique_clients: parseNumberSafe(totals.unique_clients),
      shipping_total: parseNumberSafe(totals.shipping_total),
      insurance_total: parseNumberSafe(totals.insurance_total),
      product_revenue: parseNumberSafe(totals.product_revenue),
      discounts_total: parseNumberSafe(totals.discounts_total),
      net_revenue: parseNumberSafe(totals.net_revenue),
      cmv_total: parseNumberSafe(totals.cmv_total),
      gross_margin_value: parseNumberSafe(totals.gross_margin_value),
      gross_margin_pct: totals.gross_margin_pct === null || totals.gross_margin_pct === undefined
        ? null
        : clampPercentage(parseNumberSafe(totals.gross_margin_pct)),
      first_sale_date: String(totals.first_sale_date ?? ''),
      last_sale_date: String(totals.last_sale_date ?? ''),
    },
    monthly_series: Array.isArray(raw.monthly_series)
      ? (raw.monthly_series as Record<string, unknown>[]).map((m) => ({
          month: String(m.month ?? ''),
          revenue: parseNumberSafe(m.revenue),
          orders: parseNumberSafe(m.orders),
          avg_ticket: parseNumberSafe(m.avg_ticket),
          units: parseNumberSafe(m.units),
          unique_clients: parseNumberSafe(m.unique_clients),
          new_clients: parseNumberSafe(m.new_clients),
          returning_clients: parseNumberSafe(m.returning_clients),
          new_clients_revenue: parseNumberSafe(m.new_clients_revenue),
          returning_clients_revenue: parseNumberSafe(m.returning_clients_revenue),
          new_clients_orders: parseNumberSafe(m.new_clients_orders),
          returning_clients_orders: parseNumberSafe(m.returning_clients_orders),
          shipping_total: parseNumberSafe(m.shipping_total),
          shipping_per_order: parseNumberSafe(m.shipping_per_order),
          insurance_total: parseNumberSafe(m.insurance_total),
          pix_revenue: parseNumberSafe(m.pix_revenue),
          card_revenue: parseNumberSafe(m.card_revenue),
          cash_revenue: parseNumberSafe(m.cash_revenue),
          discounts_total: parseNumberSafe(m.discounts_total),
          net_revenue: parseNumberSafe(m.net_revenue),
          cmv: parseNumberSafe(m.cmv),
          gross_margin_value: parseNumberSafe(m.gross_margin_value),
          gross_margin_pct: m.gross_margin_pct === null || m.gross_margin_pct === undefined
            ? null
            : clampPercentage(parseNumberSafe(m.gross_margin_pct)),
          growth_pct: m.growth_pct === null || m.growth_pct === undefined
            ? null
            : parseNumberSafe(m.growth_pct),
        }))
      : [],
    geo: {
      by_state: mapGeoState(geo.by_state),
      by_city: Array.isArray(geo.by_city)
        ? (geo.by_city as Record<string, unknown>[]).map((g) => ({
            city: String(g.city ?? '—'),
            uf: String(g.uf ?? '—'),
            revenue: parseNumberSafe(g.revenue),
            orders: parseNumberSafe(g.orders),
            clients: parseNumberSafe(g.clients),
            avg_ticket: parseNumberSafe(g.avg_ticket),
          }))
        : [],
    },
    logistics: {
      shipped_orders: parseNumberSafe(logistics.shipped_orders),
      delivered_orders: parseNumberSafe(logistics.delivered_orders),
      avg_delivery_days: logistics.avg_delivery_days === null || logistics.avg_delivery_days === undefined
        ? null
        : parseNumberSafe(logistics.avg_delivery_days),
      by_state: Array.isArray(logistics.by_state)
        ? (logistics.by_state as Record<string, unknown>[]).map((s) => ({
            uf: String(s.uf ?? '—'),
            delivered_orders: parseNumberSafe(s.delivered_orders),
            avg_delivery_days: parseNumberSafe(s.avg_delivery_days),
          }))
        : [],
    },
    payments_quality: {
      total_transactions: parseNumberSafe(payments.total_transactions),
      paid: parseNumberSafe(payments.paid),
      pending: parseNumberSafe(payments.pending),
      refunded: parseNumberSafe(payments.refunded),
      disputed: parseNumberSafe(payments.disputed),
      chargeback_rate_pct: payments.chargeback_rate_pct === null || payments.chargeback_rate_pct === undefined
        ? null
        : parseNumberSafe(payments.chargeback_rate_pct),
      refund_rate_pct: payments.refund_rate_pct === null || payments.refund_rate_pct === undefined
        ? null
        : parseNumberSafe(payments.refund_rate_pct),
    },
    crm: {
      clients_with_purchase: parseNumberSafe(crm.clients_with_purchase),
      repeat_clients: parseNumberSafe(crm.repeat_clients),
      repurchase_rate_pct: crm.repurchase_rate_pct === null || crm.repurchase_rate_pct === undefined
        ? null
        : parseNumberSafe(crm.repurchase_rate_pct),
      purchase_frequency: crm.purchase_frequency === null || crm.purchase_frequency === undefined
        ? null
        : parseNumberSafe(crm.purchase_frequency),
      avg_ltv: crm.avg_ltv === null || crm.avg_ltv === undefined
        ? null
        : parseNumberSafe(crm.avg_ltv),
      avg_days_between_purchases: crm.avg_days_between_purchases === null || crm.avg_days_between_purchases === undefined
        ? null
        : parseNumberSafe(crm.avg_days_between_purchases),
    },
    stock: {
      products_in_stock: parseNumberSafe(stock.products_in_stock),
      total_units: parseNumberSafe(stock.total_units),
      below_minimum: parseNumberSafe(stock.below_minimum),
      out_of_stock_selling: parseNumberSafe(stock.out_of_stock_selling),
      critical: Array.isArray(stock.critical)
        ? (stock.critical as Record<string, unknown>[]).map((s) => ({
            product_id: parseNumberSafe(s.product_id),
            name: String(s.name ?? ''),
            brand: typeof s.brand === 'string' ? s.brand : null,
            stock: parseNumberSafe(s.stock),
            minimum_stock: parseNumberSafe(s.minimum_stock),
            units_30d: parseNumberSafe(s.units_30d),
            daily_avg: parseNumberSafe(s.daily_avg),
            coverage_days: s.coverage_days === null || s.coverage_days === undefined
              ? null
              : parseNumberSafe(s.coverage_days),
          }))
        : [],
    },
  };
};

export interface TopProductStock {
  productId: number;
  name: string;
  brand: string | null;
  /** Unidades vendidas no período. */
  units: number;
  revenue: number;
  stock: number;
  minimumStock: number;
  units30d: number;
  /** Dias que o estoque dura no ritmo dos últimos 30 dias; null sem venda em 30 dias. */
  coverageDays: number | null;
}

/** Mais vendidos do período com o estoque de agora (para ver o que precisa de reposição). */
export const getTopProductsStock = async ({
  startDate,
  endDate,
  limit = 15,
}: { startDate: string; endDate: string; limit?: number }): Promise<TopProductStock[]> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/dashboard/get_top_products_stock`, {
    method: 'POST',
    headers: dashboardHeaders(accessToken),
    body: JSON.stringify({ start_date: startDate, end_date: endDate, limit }),
  });
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao carregar os produtos mais vendidos.');
  return (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map((row) => ({
    productId: parseNumberSafe(row.product_id),
    name: String(row.name ?? ''),
    brand: typeof row.brand === 'string' ? row.brand : null,
    units: parseNumberSafe(row.units),
    revenue: parseNumberSafe(row.revenue),
    stock: parseNumberSafe(row.stock),
    minimumStock: parseNumberSafe(row.minimum_stock),
    units30d: parseNumberSafe(row.units_30d),
    coverageDays: row.coverage_days === null || row.coverage_days === undefined ? null : parseNumberSafe(row.coverage_days),
  }));
};
