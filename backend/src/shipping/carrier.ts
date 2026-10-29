// Regras de frete portadas do fluxo "[ Webhook ] - Pagamentos" da Hyperflow.

export interface Quote {
  id?: number | string;
  name?: string;
  service?: string;
  price?: string | number;
  custom_price?: string | number;
  error?: unknown;
  company?: { name?: string };
}

export type CarrierRule =
  | 'jadlog'
  | 'loggi_express'
  | 'jt_standard'
  | 'correios_sedex_fallback'
  | 'correios_outro_servico_fallback'
  | 'correios_pac_fallback';

/** Estados em que a transportadora obrigatória é a Jadlog (sem fallback). */
export const JADLOG_STATES = new Set([
  'RJ', 'MG', 'GO', 'MT', 'TO', 'BA', 'PI', 'MA', 'PA', 'RO', 'AM', 'AC', 'RR', 'AP', 'CE', 'RN',
]);

const STATES: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE',
  'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT',
  'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR',
  pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN',
  'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP',
  sergipe: 'SE', tocantins: 'TO',
};

export const normalizeText = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** "Minas Gerais", "mg", "M.G." → "MG". */
export function normalizeState(value: unknown): string {
  const text = normalizeText(value).replace(/\./g, '').trim();
  if (/^[a-z]{2}$/.test(text)) return text.toUpperCase();
  return STATES[text] ?? String(value ?? '').trim().toUpperCase();
}

export const quotePrice = (quote: Quote) => Number(quote.custom_price || quote.price || 0);

const company = (quote: Quote) => normalizeText(quote.company?.name);
const searchText = (quote: Quote) => [quote.name, quote.service, quote.company?.name].map(normalizeText).join(' ');
const isJadlog = (quote: Quote) => company(quote).includes('jadlog');
const isCorreios = (quote: Quote) => company(quote).includes('correios');
const isLoggiExpress = (quote: Quote) => company(quote).includes('loggi') && searchText(quote).includes('express');
// No Melhor Envio a J&T Express aparece como "JeT" (serviço Standard).
const isJt = (quote: Quote) => /^(jet|j&t|j ?t)\b/.test(company(quote));
const isSedex = (quote: Quote) => searchText(quote).includes('sedex');
const isPac = (quote: Quote) => searchText(quote).includes('pac');
const cheapest = (quotes: Quote[]) => [...quotes].sort((a, b) => quotePrice(a) - quotePrice(b))[0];

export class NoCarrierError extends Error {}

/** Transportadora que o usuário pode escolher na venda. */
export const CARRIERS = ['jadlog', 'loggi', 'correios', 'jt'] as const;
export type Carrier = (typeof CARRIERS)[number];

export const isCarrier = (value: unknown): value is Carrier => (CARRIERS as readonly unknown[]).includes(value);

/** Transportadora da regra para o estado: Jadlog nos estados da lista, Loggi nos demais. */
export const defaultCarrier = (destinationState: string): Carrier =>
  JADLOG_STATES.has(normalizeState(destinationState)) ? 'jadlog' : 'loggi';

type Step = [CarrierRule, (quote: Quote) => boolean];

const CORREIOS_STEPS: Step[] = [
  ['correios_sedex_fallback', (quote) => isCorreios(quote) && isSedex(quote)],
  ['correios_outro_servico_fallback', (quote) => isCorreios(quote) && !isPac(quote)],
  ['correios_pac_fallback', (quote) => isCorreios(quote) && isPac(quote)],
];

const STEPS: Record<Carrier, Step[]> = {
  jadlog: [['jadlog', isJadlog]],
  loggi: [['loggi_express', isLoggiExpress], ...CORREIOS_STEPS],
  correios: CORREIOS_STEPS,
  jt: [['jt_standard', isJt], ...CORREIOS_STEPS],
};

const NO_QUOTE: Record<Carrier, string> = {
  jadlog: 'da Jadlog',
  loggi: 'da Loggi Express nem dos Correios',
  correios: 'dos Correios',
  jt: 'da J&T Express nem dos Correios',
};

/**
 * Sem escolha, vale a regra do estado (defaultCarrier).
 * Jadlog: menor cotação da Jadlog, senão erro.
 * Loggi: Loggi Express → Correios SEDEX → outro serviço dos Correios (não PAC) → PAC → erro.
 * Correios: SEDEX → outro serviço (não PAC) → PAC → erro.
 * J&T Express: J&T Standard → Correios (SEDEX → outro serviço → PAC) → erro.
 */
export function selectQuote(
  quotes: Quote[],
  destinationState: string,
  carrier: Carrier = defaultCarrier(destinationState),
): { quote: Quote; rule: CarrierRule } {
  const valid = quotes.filter((quote) => quote && !quote.error && quote.id && quotePrice(quote) > 0);
  for (const [rule, accepts] of STEPS[carrier]) {
    const quote = cheapest(valid.filter(accepts));
    if (quote) return { quote, rule };
  }
  throw new NoCarrierError(`Nenhuma cotação válida ${NO_QUOTE[carrier]} para ${normalizeState(destinationState)}`);
}

/** "Jadlog - Package": nome que vai na mensagem ao cliente. */
export function carrierLabel(quote: Quote): string {
  const service = String(quote.name ?? '');
  const pretty = service ? service.charAt(0).toUpperCase() + service.slice(1).toLowerCase() : '';
  return [quote.company?.name, pretty].filter(Boolean).join(' - ');
}

/**
 * Correios devolvem o código próprio (AD...BR). Jadlog e Loggi podem não ter:
 * nesse caso vale o rastreio do Melhor Envio (ME...BR).
 */
export function extractTracking(
  order: Record<string, unknown> | null | undefined,
  tracking: Record<string, Record<string, unknown> | undefined> | null | undefined,
  orderId: string,
): { code: string | null; source: 'transportadora' | 'melhor_envio' | null } {
  const entry = tracking?.[orderId];
  const carrier = (order?.tracking || order?.tracking_code || entry?.tracking) as string | undefined;
  if (carrier) return { code: carrier, source: 'transportadora' };
  const own = (order?.self_tracking || entry?.melhorenvio_tracking) as string | undefined;
  if (own) return { code: own, source: 'melhor_envio' };
  return { code: null, source: null };
}
