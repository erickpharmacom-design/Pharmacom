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
const isSedex = (quote: Quote) => searchText(quote).includes('sedex');
const isPac = (quote: Quote) => searchText(quote).includes('pac');
const cheapest = (quotes: Quote[]) => [...quotes].sort((a, b) => quotePrice(a) - quotePrice(b))[0];

export class NoCarrierError extends Error {}

/**
 * Estados da lista Jadlog: menor cotação da Jadlog, senão erro.
 * Demais: Loggi Express → Correios SEDEX → outro serviço dos Correios (não PAC) → PAC → erro.
 */
export function selectQuote(quotes: Quote[], destinationState: string): { quote: Quote; rule: CarrierRule } {
  const valid = quotes.filter((quote) => quote && !quote.error && quote.id && quotePrice(quote) > 0);
  const state = normalizeState(destinationState);

  if (JADLOG_STATES.has(state)) {
    const quote = cheapest(valid.filter(isJadlog));
    if (quote) return { quote, rule: 'jadlog' };
    throw new NoCarrierError(`Nenhuma cotação válida da Jadlog para ${state}`);
  }

  const steps: Array<[CarrierRule, (quote: Quote) => boolean]> = [
    ['loggi_express', isLoggiExpress],
    ['correios_sedex_fallback', (quote) => isCorreios(quote) && isSedex(quote)],
    ['correios_outro_servico_fallback', (quote) => isCorreios(quote) && !isPac(quote)],
    ['correios_pac_fallback', (quote) => isCorreios(quote) && isPac(quote)],
  ];
  for (const [rule, accepts] of steps) {
    const quote = cheapest(valid.filter(accepts));
    if (quote) return { quote, rule };
  }
  throw new NoCarrierError(`Nenhuma cotação válida da Loggi Express nem dos Correios para ${state}`);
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
