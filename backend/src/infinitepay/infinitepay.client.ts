// API de checkout da InfinitePay: https://www.infinitepay.io/checkout-documentacao
const BASE_URL = 'https://api.checkout.infinitepay.io';

export interface PaymentCheckInput {
  orderNsu: string;
  transactionNsu: string;
  slug: string;
}

export interface PaymentCheck {
  success: boolean;
  paid: boolean;
  /** Centavos. */
  amount: number;
  paidAmount: number;
  installments: number;
  captureMethod: string | null;
}

export interface CheckoutLinkInput {
  orderNsu: string;
  /** Preço em centavos. */
  items: Array<{ quantity: number; price: number; description: string }>;
  webhookUrl: string;
  redirectUrl?: string;
  customer?: { name?: string; email?: string; phone_number?: string };
  address?: { cep?: string; street?: string; neighborhood?: string; number?: string; complement?: string };
}

export interface InfinitePayClient {
  /** Confirma na InfinitePay se o pagamento existe e foi pago (o webhook não tem assinatura). */
  paymentCheck(input: PaymentCheckInput): Promise<PaymentCheck>;
  /** Cria o link de pagamento; devolve a URL do checkout. */
  createCheckoutLink(input: CheckoutLinkInput): Promise<{ url: string; raw: unknown }>;
}

export function createInfinitePayClient({
  handle,
  fetch: fetchFn = globalThis.fetch,
  timeoutMs = 15_000,
  baseUrl = BASE_URL,
}: {
  handle: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  baseUrl?: string;
}): InfinitePayClient {
  const post = async (path: string, body: unknown) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
        redirect: 'error',
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) throw new Error(`InfinitePay respondeu ${response.status} em ${path}: ${JSON.stringify(data)}`);
      return data ?? {};
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async paymentCheck({ orderNsu, transactionNsu, slug }) {
      const data = await post('/payment_check', {
        handle,
        order_nsu: orderNsu,
        transaction_nsu: transactionNsu,
        slug,
      });
      return {
        success: data.success === true,
        paid: data.paid === true,
        amount: Number(data.amount ?? 0),
        paidAmount: Number(data.paid_amount ?? data.amount ?? 0),
        installments: Number(data.installments ?? 1) || 1,
        captureMethod: typeof data.capture_method === 'string' ? data.capture_method : null,
      };
    },

    async createCheckoutLink({ orderNsu, items, webhookUrl, redirectUrl, customer, address }) {
      const data = await post('/links', {
        handle,
        order_nsu: orderNsu,
        items,
        webhook_url: webhookUrl,
        ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
        ...(customer ? { customer } : {}),
        ...(address ? { address } : {}),
      });
      const url = (data.url ?? data.link ?? data.checkout_url) as unknown;
      if (typeof url !== 'string' || !url.startsWith('https://')) {
        throw new Error(`InfinitePay não devolveu o link de pagamento: ${JSON.stringify(data)}`);
      }
      return { url, raw: data };
    },
  };
}
