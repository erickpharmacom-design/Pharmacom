import type { Quote } from '../shipping/carrier.js';

export interface MelhorEnvioClient {
  /** Link (S3 assinado, temporário) do PDF da etiqueta; null se ainda não estiver disponível. */
  labelUrl(orderId: string): Promise<string | null>;
  /** Link da DACE (declaração de conteúdo, o "verso"); null se não houver. */
  daceUrl(orderId: string): Promise<string | null>;
  /** Saldo da conta (GET /api/v2/me/balance), usado para pagar os fretes. */
  balance(): Promise<MelhorEnvioBalance>;
}

export interface MelhorEnvioBalance {
  /** Saldo disponível, em reais. */
  balance: number;
  /** Valor reservado (fretes comprados ainda não postados), quando o Melhor Envio informa. */
  reserved: number | null;
  /** Débitos pendentes, quando o Melhor Envio informa. */
  debts: number | null;
}

const toAmount = (value: unknown): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim().replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

/** Aceita { balance, reserved?, debts? } ou o número puro. */
export function parseBalance(body: unknown): MelhorEnvioBalance | null {
  const record = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const balance = toAmount(record ? record.balance : body);
  if (balance === null) return null;
  return { balance, reserved: toAmount(record?.reserved), debts: toAmount(record?.debts) };
}

/** Chamadas de compra de frete (fluxo do webhook de pagamento). */
export interface MelhorEnvioShippingClient {
  calculate(payload: Record<string, unknown>): Promise<Quote[]>;
  /** Coloca o envio no carrinho; devolve o id do pedido no Melhor Envio. */
  addToCart(payload: Record<string, unknown>): Promise<Record<string, unknown> & { id: string }>;
  /** Paga o frete com o saldo da conta. */
  checkout(orderId: string): Promise<Record<string, unknown>>;
  generate(orderId: string): Promise<Record<string, unknown>>;
  getOrder(orderId: string): Promise<Record<string, unknown>>;
  tracking(orderIds: string[]): Promise<Record<string, Record<string, unknown>>>;
}

/** Token fixo ou função que lê o token atual (renovado pelo backend). */
export type TokenSource = string | (() => Promise<string>);

export interface MelhorEnvioConfig {
  token: TokenSource;
  email: string;
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export class MelhorEnvioError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

const isHttpsUrl = (value: string) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

function createRequester({ token, email, baseUrl, fetch: fetchFn = globalThis.fetch, timeoutMs = 15_000 }: MelhorEnvioConfig) {
  const base = baseUrl.replace(/\/+$/, '');
  const currentToken = async () => (typeof token === 'string' ? token : token());

  return async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchFn(`${base}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await currentToken()}`,
          'User-Agent': `Pharmacom (${email})`,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        // Chamada autenticada: não segue redirecionamento para outro lugar com o token.
        redirect: 'error',
      });
    } finally {
      clearTimeout(timer);
    }
  };
}

// Mesmas chamadas que o fluxo get_label da Hyperflow fazia.
export function createMelhorEnvioClient(config: MelhorEnvioConfig): MelhorEnvioClient {
  const request = createRequester(config);

  const fetchPrintUrl = async (path: string, orderId: string) => {
    const response = await request('GET', `/api/v2/me/imprimir/${path}/${encodeURIComponent(orderId)}`);

    // 404/422: arquivo não existe ou ainda está sendo gerado (E-PRT-0011).
    if (response.status === 404 || response.status === 422) return null;
    if (!response.ok) throw new Error(`Melhor Envio respondeu ${response.status} em /imprimir/${path}`);

    const body = (await response.json().catch(() => null)) as unknown;
    // Hoje vem uma lista com um link por volume (["https://…pdf"]); já veio texto puro ou { url }.
    const first = Array.isArray(body) ? body[0] : body;
    const url = typeof first === 'string' ? first : (first as { url?: unknown } | null)?.url;
    // O link vai para dentro do HTML da página de impressão: só https válido passa.
    if (typeof url !== 'string' || !isHttpsUrl(url)) {
      throw new Error(`Resposta do Melhor Envio sem URL em /imprimir/${path}`);
    }
    return url;
  };

  return {
    labelUrl: (orderId) => fetchPrintUrl('pdf', orderId),
    daceUrl: (orderId) => fetchPrintUrl('dace/pdf', orderId),
    async balance() {
      const response = await request('GET', '/api/v2/me/balance');
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) {
        throw new MelhorEnvioError(`Melhor Envio respondeu ${response.status} em /me/balance`, response.status, body);
      }
      const parsed = parseBalance(body);
      if (!parsed) throw new MelhorEnvioError('Resposta do Melhor Envio sem saldo em /me/balance', response.status, body);
      return parsed;
    },
  };
}

// Mesmas chamadas que o fluxo "[ Webhook ] - Pagamentos" fazia.
export function createMelhorEnvioShippingClient(config: MelhorEnvioConfig): MelhorEnvioShippingClient {
  const request = createRequester({ timeoutMs: 30_000, ...config });

  const json = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
    const response = await request(method, path, body);
    const data = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      throw new MelhorEnvioError(`Melhor Envio respondeu ${response.status} em ${path}: ${JSON.stringify(data)}`, response.status, data);
    }
    return data as T;
  };

  return {
    async calculate(payload) {
      const quotes = await json<unknown>('POST', '/api/v2/me/shipment/calculate', payload);
      return Array.isArray(quotes) ? (quotes as Quote[]) : [];
    },

    async addToCart(payload) {
      const cart = await json<Record<string, unknown>>('POST', '/api/v2/me/cart', payload);
      if (!cart?.id) throw new MelhorEnvioError('Melhor Envio não devolveu o id do envio no carrinho', 200, cart);
      return { ...cart, id: String(cart.id) };
    },

    checkout: (orderId) => json('POST', '/api/v2/me/shipment/checkout', { orders: [orderId] }),
    generate: (orderId) => json('POST', '/api/v2/me/shipment/generate', { orders: [orderId] }),
    getOrder: (orderId) => json('GET', `/api/v2/me/orders/${encodeURIComponent(orderId)}`),
    tracking: (orderIds) => json('POST', '/api/v2/me/shipment/tracking', { orders: orderIds }),
  };
}
