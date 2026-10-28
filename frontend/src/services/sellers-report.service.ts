import {
  backendClientId,
  dashboardWebsiteHost,
  fetchWithAuth,
  getAccessToken,
  getErrorMessage,
  parseNumberSafe,
  usesOwnDashboardApi
} from '@/lib/api';
import { freshHeaders } from '@/lib/freshRequests';

export interface SellerReportDailyPoint {
  date: string;
  revenue: number;
  sales: number;
}

export interface SellerReportRecord {
  sellerId: string;
  sellerName: string;
  rank: number;
  revenue: number;
  sales: number;
  avgTicket: number;
  units: number | null;
  conversion: number | null;
  goal: number | null;
  previousRevenue: number | null;
  largestSale: number | null;
  activeDays: number | null;
  streakDays: number | null;
  dailySeries: SellerReportDailyPoint[];
}

export interface SellersReportData {
  startDate: string;
  endDate: string;
  sellers: SellerReportRecord[];
  totals: {
    revenue: number;
    sales: number;
    avgTicket: number;
    sellers: number;
  };
}

const REPORT_ENDPOINT = dashboardWebsiteHost
  ? `${dashboardWebsiteHost}/reports/vendedores`
  : 'https://runtime.hyperflowapis.global/api/dbplpR18g/website/reports/vendedores';

const readRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};

const parseJsonLike = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return value;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return value;
  }
};

const pick = (records: Record<string, unknown>[], keys: string[]): unknown => {
  for (const record of records) {
    for (const key of keys) {
      const value = record[key];
      if (value !== undefined && value !== null && value !== '') return value;
    }
  }
  return undefined;
};

const pickNumber = (records: Record<string, unknown>[], keys: string[]): number | null => {
  let value = pick(records, keys);
  if (value === undefined) return null;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    value = pick(
      [value as Record<string, unknown>],
      ['value', 'amount', 'valor', 'total', 'revenue', 'faturamento', 'count', 'quantity', 'quantidade']
    );
  }
  return value === undefined ? null : parseNumberSafe(value);
};

const extractRows = (value: unknown, depth = 0): Record<string, unknown>[] | null => {
  if (depth > 6 || value == null) return null;
  const parsedValue = parseJsonLike(value);
  if (parsedValue !== value) return extractRows(parsedValue, depth + 1);

  if (Array.isArray(parsedValue)) {
    if (!parsedValue.length) return [];
    const objects = parsedValue.filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    );
    const looksLikeRows = objects.some((item) =>
      [
        'seller_id', 'seller_name', 'vendedor_id', 'vendedor_nome', 'nome',
        'revenue', 'faturamento', 'total_vendido', 'sales', 'vendas', 'quantidade_vendas',
      ].some((key) => key in item)
    );
    if (looksLikeRows) return objects;
    for (const item of parsedValue) {
      const nested = extractRows(item, depth + 1);
      if (nested) return nested;
    }
    return null;
  }

  if (typeof parsedValue !== 'object') return null;
  const object = parsedValue as Record<string, unknown>;
  const preferredKeys = [
    'vendedores',
    'sellers',
    'ranking',
    'items',
    'rows',
    'records',
    'cadastros',
    'lista_vendedores',
    'ranking_vendedores',
    'report',
    'relatorio',
    'payload',
    'data',
    'result',
    'return',
    'get_vendedores',
    'reports_vendedores',
  ];

  for (const key of preferredKeys) {
    if (!(key in object)) continue;
    const nested = extractRows(object[key], depth + 1);
    if (nested) return nested;
  }

  for (const nestedValue of Object.values(object)) {
    const nested = extractRows(nestedValue, depth + 1);
    if (nested) return nested;
  }
  return null;
};

const findBackendError = (value: unknown, depth = 0): string | null => {
  if (depth > 6 || value == null) return null;
  const parsedValue = parseJsonLike(value);
  if (parsedValue !== value) return findBackendError(parsedValue, depth + 1);

  if (Array.isArray(parsedValue)) {
    for (const item of parsedValue) {
      const nested = findBackendError(item, depth + 1);
      if (nested) return nested;
    }
    return null;
  }

  if (typeof parsedValue !== 'object') return null;
  const object = parsedValue as Record<string, unknown>;
  const explicitlyFailed =
    object.success === false ||
    object.ok === false ||
    object.status === 'error' ||
    object.error === true;
  if (explicitlyFailed) {
    const message = pick([object], ['message', 'error_message', 'erro', 'detail', 'details']);
    return typeof message === 'string' && message.trim()
      ? message.trim()
      : 'O relatório de vendedores retornou uma falha.';
  }

  for (const nestedValue of Object.values(object)) {
    const nested = findBackendError(nestedValue, depth + 1);
    if (nested) return nested;
  }
  return null;
};

const normalizeDailySeries = (records: Record<string, unknown>[]): SellerReportDailyPoint[] => {
  const raw = parseJsonLike(
    pick(records, ['daily_series', 'serie_diaria', 'timeline', 'evolution', 'evolucao'])
  );
  if (!Array.isArray(raw)) return [];

  return raw
    .map((item) => {
      const record = readRecord(item);
      const date = String(pick([record], ['date', 'data']) ?? '');
      if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
      return {
        date,
        revenue: pickNumber([record], ['revenue', 'faturamento', 'total', 'valor']) ?? 0,
        sales: pickNumber([record], ['sales', 'vendas', 'orders', 'pedidos', 'quantidade']) ?? 0,
      };
    })
    .filter((item): item is SellerReportDailyPoint => item !== null);
};

const normalizeSeller = (row: Record<string, unknown>, index: number): SellerReportRecord | null => {
  const metrics = readRecord(pick([row], ['metrics', 'metricas', 'totals', 'totais', 'performance', 'summary', 'resumo']));
  const identity = readRecord(pick([row], ['seller', 'vendedor', 'user', 'usuario', 'employee', 'funcionario']));
  const records = [row, metrics, identity];
  const sellerId = String(
    pick(records, [
      'seller_id',
      'vendedor_id',
      'salesperson_id',
      'user_id',
      'usuario_id',
      'employee_id',
      'funcionario_id',
      'responsible_user_id',
      'id',
    ]) ?? `seller-${index + 1}`
  );
  const explicitName = pick(records, [
    'seller_name',
    'vendedor_nome',
    'nome_vendedor',
    'salesperson_name',
    'user_name',
    'usuario_nome',
    'employee_name',
    'funcionario_nome',
    'responsible_user_name',
    'full_name',
    'name',
    'nome',
  ]);
  const sellerName = String(
    explicitName ?? (typeof row.vendedor === 'string' ? row.vendedor : '')
  ).trim();
  if (!sellerName) return null;

  const revenue = pickNumber(records, [
    'revenue',
    'total_revenue',
    'sales_value',
    'total_sales_value',
    'faturamento',
    'faturamento_total',
    'faturamento_bruto',
    'total_faturado',
    'total_vendido',
    'valor_vendas',
    'valor_total_vendas',
    'valor_total',
    'total_amount',
    'total',
  ]) ?? 0;
  const sales = pickNumber(records, [
    'sales',
    'sales_count',
    'total_sales',
    'orders',
    'orders_count',
    'order_count',
    'vendas',
    'qtd_vendas',
    'numero_vendas',
    'quantidade_vendas',
    'total_vendas',
    'pedidos',
    'quantidade_pedidos',
  ]) ?? 0;
  const reportedAvgTicket = pickNumber(records, [
    'avg_ticket',
    'average_ticket',
    'average_order_value',
    'ticket_medio',
    'media_ticket',
    'media_vendas',
  ]);
  const rawConversion = pickNumber(records, [
    'conversion',
    'conversion_rate',
    'conversao',
    'taxa_conversao',
    'percentual_conversao',
  ]);
  const conversion =
    rawConversion !== null && Math.abs(rawConversion) <= 1
      ? rawConversion * 100
      : rawConversion;

  return {
    sellerId,
    sellerName,
    rank: pickNumber(records, ['rank', 'ranking', 'position', 'posicao', 'colocacao']) ?? index + 1,
    revenue,
    sales,
    avgTicket: reportedAvgTicket ?? (sales > 0 ? revenue / sales : 0),
    units: pickNumber(records, ['units', 'items', 'unidades', 'itens_vendidos', 'quantidade_itens']),
    conversion,
    goal: pickNumber(records, ['goal', 'revenue_goal', 'meta', 'meta_faturamento']),
    previousRevenue: pickNumber(records, [
      'previous_revenue',
      'previous_period_revenue',
      'faturamento_anterior',
      'periodo_anterior',
    ]),
    largestSale: pickNumber(records, [
      'largest_sale',
      'largest_order',
      'largest_order_value',
      'maior_venda',
      'maior_pedido',
      'valor_maior_venda',
    ]),
    activeDays: pickNumber(records, ['active_days', 'sales_days', 'dias_ativos', 'dias_com_venda']),
    streakDays: pickNumber(records, ['streak_days', 'sales_streak', 'sequencia_dias', 'dias_consecutivos']),
    dailySeries: normalizeDailySeries(records),
  };
};

export const getSellersReport = async ({
  startDate,
  endDate,
  signal,
}: {
  startDate: string;
  endDate: string;
  signal?: AbortSignal;
}): Promise<SellersReportData> => {
  if (!backendClientId) throw new Error('Configuração indisponível: client_id não definido.');
  const accessToken = getAccessToken();

  const response = await fetchWithAuth(REPORT_ENDPOINT, {
    method: 'POST',
    signal,
    headers: {
      client_id: backendClientId,
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...freshHeaders(usesOwnDashboardApi),
    },
    body: JSON.stringify({ start_date: startDate, end_date: endDate }),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const backendError = findBackendError(data);
  if (!response.ok || backendError) {
    const message = backendError || getErrorMessage(data);
    if (response.status === 400 && message === 'Falha ao listar o cadastros') {
      throw new Error('A API de vendedores não conseguiu processar o período selecionado (HTTP 400).');
    }
    throw new Error(
      message ||
      `Falha ao carregar o relatório de vendedores${response.status ? ` (HTTP ${response.status})` : ''}.`
    );
  }

  const rows = extractRows(data);
  if (!rows) throw new Error('Resposta do relatório de vendedores em formato inesperado.');

  const sellers = rows
    .map(normalizeSeller)
    .filter((seller): seller is SellerReportRecord => seller !== null)
    .sort((left, right) =>
      right.revenue - left.revenue ||
      right.sales - left.sales ||
      right.avgTicket - left.avgTicket ||
      left.sellerName.localeCompare(right.sellerName, 'pt-BR')
    )
    .map((seller, index) => ({ ...seller, rank: index + 1 }));

  const revenue = sellers.reduce((sum, seller) => sum + seller.revenue, 0);
  const sales = sellers.reduce((sum, seller) => sum + seller.sales, 0);

  return {
    startDate,
    endDate,
    sellers,
    totals: {
      revenue,
      sales,
      avgTicket: sales > 0 ? revenue / sales : 0,
      sellers: sellers.length,
    },
  };
};
