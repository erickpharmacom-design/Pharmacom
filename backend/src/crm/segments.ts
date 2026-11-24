// Segmentação Ouro/Prata/Bronze e campanhas por público.
// O cálculo do score e dos tercis roda no banco (crm.compute_client_segments, migration
// 20261125000000); aqui ficam as regras puras: indicadores do painel, matriz de movimentação,
// filtros da lista, elegibilidade de envio e janela de contato.

export const RULE_VERSION = 'v1';

export const SEGMENTS = ['gold', 'silver', 'bronze'] as const;
export type Segment = (typeof SEGMENTS)[number];
/** 'none' = sem compra paga até a data (fica fora dos tercis). */
export type SegmentOrNone = Segment | 'none';
export const SEGMENTS_OR_NONE: SegmentOrNone[] = [...SEGMENTS, 'none'];

export const MOVEMENTS = ['new', 'up', 'down', 'kept'] as const;
export type Movement = (typeof MOVEMENTS)[number];

export const CONSENTS = ['opt_in', 'opt_out', 'unknown'] as const;
export type Consent = (typeof CONSENTS)[number];

const round2 = (value: number) => Math.round(value * 100) / 100;
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** Tercil pela posição no ranking (1 = maior score): Ouro até CEIL(N/3), Prata até CEIL(2N/3). Igual ao SQL. */
export const segmentForPosition = (position: number, total: number): Segment =>
  position <= Math.ceil(total / 3) ? 'gold' : position <= Math.ceil((total * 2) / 3) ? 'silver' : 'bronze';

const SEGMENT_RANK: Record<Segment, number> = { gold: 3, silver: 2, bronze: 1 };

export const movementBetween = (previous: Segment | null, current: Segment): Movement =>
  previous === null ? 'new' : previous === current ? 'kept' : SEGMENT_RANK[current] > SEGMENT_RANK[previous] ? 'up' : 'down';

// ── Painel ────────────────────────────────────────────────────────────────────

/** Números crus por segmento, vindos do banco (pedidos pagos do período). */
export interface SegmentMetricsRow {
  segment: SegmentOrNone;
  /** Clientes do segmento na data do snapshot (com ou sem compra no período). */
  clients: number;
  /** Clientes do segmento que compraram no período. */
  buyers: number;
  revenue: number;
  profit: number;
  orders: number;
  units: number;
  distinct_products: number;
}

export interface SegmentMetrics extends SegmentMetricsRow {
  /** Lucro ÷ faturamento, em %. */
  margin_pct: number | null;
  /** Faturamento ÷ pedidos. */
  avg_ticket: number | null;
  /** Faturamento ÷ quantidade de produtos. */
  avg_price: number | null;
  share_revenue_pct: number | null;
  share_orders_pct: number | null;
  share_clients_pct: number | null;
}

export interface SegmentSummary {
  segments: SegmentMetrics[];
  totals: SegmentMetrics;
}

const derive = (row: SegmentMetricsRow, totals: { revenue: number; orders: number; clients: number }): SegmentMetrics => {
  const pct = (part: number, whole: number) => {
    const value = ratio(part, whole);
    return value === null ? null : round2(value * 100);
  };
  const money = (part: number, whole: number) => {
    const value = ratio(part, whole);
    return value === null ? null : round2(value);
  };
  return {
    ...row,
    margin_pct: pct(row.profit, row.revenue),
    avg_ticket: money(row.revenue, row.orders),
    avg_price: money(row.revenue, row.units),
    share_revenue_pct: pct(row.revenue, totals.revenue),
    share_orders_pct: pct(row.orders, totals.orders),
    share_clients_pct: pct(row.clients, totals.clients),
  };
};

/**
 * Indicadores por segmento, sempre na ordem Ouro, Prata, Bronze, Sem compra (zerados quando faltam).
 * "Produtos únicos" do total não é a soma dos segmentos (o mesmo produto aparece em vários): vem à parte.
 */
export function buildSegmentSummary(rows: SegmentMetricsRow[], totalDistinctProducts: number): SegmentSummary {
  const bySegment = new Map(rows.map((row) => [row.segment, row]));
  const ordered: SegmentMetricsRow[] = SEGMENTS_OR_NONE.map(
    (segment) => bySegment.get(segment) ?? { segment, clients: 0, buyers: 0, revenue: 0, profit: 0, orders: 0, units: 0, distinct_products: 0 },
  );
  const sum = (key: 'clients' | 'buyers' | 'revenue' | 'profit' | 'orders' | 'units') => ordered.reduce((acc, row) => acc + row[key], 0);
  const totalRow: SegmentMetricsRow & { segment: SegmentOrNone } = {
    segment: 'none',
    clients: sum('clients'),
    buyers: sum('buyers'),
    revenue: round2(sum('revenue')),
    profit: round2(sum('profit')),
    orders: sum('orders'),
    units: sum('units'),
    distinct_products: totalDistinctProducts,
  };
  const base = { revenue: totalRow.revenue, orders: totalRow.orders, clients: totalRow.clients };
  return { segments: ordered.map((row) => derive(row, base)), totals: derive(totalRow, base) };
}

// ── Matriz de movimentação ───────────────────────────────────────────────────

export interface TransitionRow {
  from: SegmentOrNone;
  to: SegmentOrNone;
  clients: number;
  /** Faturamento e lucro do grupo entre as duas datas (pedidos depois da data inicial até a final). */
  revenue: number;
  profit: number;
}

export interface TransitionMatrix {
  cells: TransitionRow[];
  upgrades: number;
  downgrades: number;
  kept: number;
  entered: number;
  /** Entre as datas, cada grupo (promovidos, rebaixados, mantidos, novos). */
  groups: Array<{ group: 'up' | 'down' | 'kept' | 'new'; clients: number; revenue: number; profit: number }>;
}

const rankOf = (segment: SegmentOrNone) => (segment === 'none' ? 0 : SEGMENT_RANK[segment]);

export const transitionGroup = (from: SegmentOrNone, to: SegmentOrNone): 'up' | 'down' | 'kept' | 'new' | null => {
  if (to === 'none') return null;
  if (from === 'none') return 'new';
  if (from === to) return 'kept';
  return rankOf(to) > rankOf(from) ? 'up' : 'down';
};

/** Matriz completa (de × para, inclusive "sem compra"), com as células que faltam zeradas. */
export function buildTransitionMatrix(rows: TransitionRow[]): TransitionMatrix {
  const key = (from: SegmentOrNone, to: SegmentOrNone) => `${from}>${to}`;
  const found = new Map(rows.map((row) => [key(row.from, row.to), row]));
  const cells = SEGMENTS_OR_NONE.flatMap((from) =>
    SEGMENTS_OR_NONE.map((to) => found.get(key(from, to)) ?? { from, to, clients: 0, revenue: 0, profit: 0 }),
  );
  const groups = (['up', 'down', 'kept', 'new'] as const).map((group) => {
    const members = cells.filter((cell) => transitionGroup(cell.from, cell.to) === group);
    return {
      group,
      clients: members.reduce((acc, cell) => acc + cell.clients, 0),
      revenue: round2(members.reduce((acc, cell) => acc + cell.revenue, 0)),
      profit: round2(members.reduce((acc, cell) => acc + cell.profit, 0)),
    };
  });
  const count = (group: 'up' | 'down' | 'kept' | 'new') => groups.find((item) => item.group === group)!.clients;
  return { cells, upgrades: count('up'), downgrades: count('down'), kept: count('kept'), entered: count('new'), groups };
}

// ── Lista de clientes ─────────────────────────────────────────────────────────

export interface ClientFilters {
  /** Snapshot usado (omitido = classificação atual). */
  reference_date?: string | null;
  segments?: SegmentOrNone[];
  previous_segments?: SegmentOrNone[];
  movements?: Movement[];
  consents?: Consent[];
  search?: string | null;
  min_revenue?: number | null;
  max_revenue?: number | null;
  min_orders?: number | null;
  max_orders?: number | null;
  /** Dias desde a última compra (na data do snapshot). */
  min_days_since?: number | null;
  max_days_since?: number | null;
  /** Comprou (pedido pago) dentro do período. */
  purchased_from?: string | null;
  purchased_to?: string | null;
  /** Só quem pode receber WhatsApp de marketing (telefone válido e sem opt-out). */
  only_contactable?: boolean;
}

export const CLIENT_SORTS = ['position', 'score', 'revenue', 'orders', 'last_purchase', 'name'] as const;
export type ClientSort = (typeof CLIENT_SORTS)[number];

/** Telefone com DDD (e DDI opcional): 10 a 13 dígitos. */
export const validPhone = (digits: string) => digits.length >= 10 && digits.length <= 13;
export const onlyDigits = (value: unknown) => String(value ?? '').replace(/\D/g, '');

/** Elegibilidade de canal mostrada na lista (WhatsApp marketing). */
export const channelEligibility = (phoneDigits: string, consent: Consent): 'eligible' | 'no_opt_in' | 'opt_out' | 'invalid_phone' => {
  if (!validPhone(phoneDigits)) return 'invalid_phone';
  if (consent === 'opt_out') return 'opt_out';
  if (consent !== 'opt_in') return 'no_opt_in';
  return 'eligible';
};

// ── Campanhas ─────────────────────────────────────────────────────────────────

/** Objetivo → categoria do template. Publicidade (todo objetivo comercial) é sempre Marketing. */
export const OBJECTIVES = {
  reactivation: { label: 'Reativação', category: 'marketing' },
  promotion: { label: 'Promoção', category: 'marketing' },
  launch: { label: 'Lançamento', category: 'marketing' },
  loyalty: { label: 'Relacionamento / fidelização', category: 'marketing' },
  service_notice: { label: 'Aviso de serviço (sem oferta)', category: 'utility' },
} as const;
export type Objective = keyof typeof OBJECTIVES;
export type Category = 'marketing' | 'utility';

export const TEMPLATE_VARIABLES = ['first_name', 'full_name', 'segment'] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export const SEGMENT_NAME: Record<SegmentOrNone, string> = { gold: 'Ouro', silver: 'Prata', bronze: 'Bronze', none: 'Sem compra' };

export const firstName = (value: string) => value.trim().split(/\s+/)[0] ?? '';

/** Valores das variáveis do template ({{1}}, {{2}}…) para um cliente. */
export function renderVariables(sources: TemplateVariable[], client: { name: string; segment: SegmentOrNone | null }): string[] {
  return sources.map((source) => {
    if (source === 'first_name') return firstName(client.name);
    if (source === 'full_name') return client.name.trim();
    return SEGMENT_NAME[client.segment ?? 'none'];
  });
}

export type SkipReason = 'invalid_phone' | 'duplicate_phone' | 'opt_out' | 'no_opt_in' | 'cooldown' | 'inactive';

export interface AudienceCandidate {
  client_id: number;
  name: string;
  phone: string | null;
  segment: SegmentOrNone | null;
  consent: Consent;
  is_active: boolean;
}

export interface AudienceRecipient {
  client_id: number;
  name: string;
  phone: string;
  segment: SegmentOrNone | null;
  status: 'eligible' | 'skipped';
  skip_reason: SkipReason | null;
  variables: string[];
}

/**
 * Quem recebe e por que os outros ficam de fora. A ordem dos motivos importa: opt-out vence tudo
 * (nunca reenviar para quem pediu para sair) e o mesmo telefone só recebe uma vez por campanha.
 */
export function resolveAudience(
  candidates: AudienceCandidate[],
  options: { requireOptIn: boolean; recentlyMessaged: Set<number>; variables: TemplateVariable[] },
): AudienceRecipient[] {
  const seenPhones = new Set<string>();
  return candidates.map((candidate) => {
    const phone = onlyDigits(candidate.phone);
    const skip = (reason: SkipReason): AudienceRecipient => ({
      client_id: candidate.client_id,
      name: candidate.name,
      phone,
      segment: candidate.segment,
      status: 'skipped',
      skip_reason: reason,
      variables: [],
    });
    if (!candidate.is_active) return skip('inactive');
    if (candidate.consent === 'opt_out') return skip('opt_out');
    if (!validPhone(phone)) return skip('invalid_phone');
    if (options.requireOptIn && candidate.consent !== 'opt_in') return skip('no_opt_in');
    if (options.recentlyMessaged.has(candidate.client_id)) return skip('cooldown');
    if (seenPhones.has(phone)) return skip('duplicate_phone');
    seenPhones.add(phone);
    return {
      client_id: candidate.client_id,
      name: candidate.name,
      phone,
      segment: candidate.segment,
      status: 'eligible',
      skip_reason: null,
      variables: renderVariables(options.variables, candidate),
    };
  });
}

export const countAudience = (recipients: Array<{ status: string; skip_reason: SkipReason | null }>) => {
  const skipped: Record<SkipReason, number> = { invalid_phone: 0, duplicate_phone: 0, opt_out: 0, no_opt_in: 0, cooldown: 0, inactive: 0 };
  let eligible = 0;
  for (const recipient of recipients) {
    if (recipient.status === 'skipped' && recipient.skip_reason) skipped[recipient.skip_reason] += 1;
    else eligible += 1;
  }
  return { total: recipients.length, eligible, skipped };
};

// ── Janela de contato ─────────────────────────────────────────────────────────

/** Envio de campanha só de segunda a sábado, das 9h às 20h (horário de São Paulo). */
export const CONTACT_WINDOW = { startHour: 9, endHour: 20, days: [1, 2, 3, 4, 5, 6] } as const;

const saoPauloParts = (now: Date) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { weekday, hour: Number(get('hour')), date: `${get('year')}-${get('month')}-${get('day')}` };
};

export const insideContactWindow = (now: Date) => {
  const { weekday, hour } = saoPauloParts(now);
  return (CONTACT_WINDOW.days as readonly number[]).includes(weekday) && hour >= CONTACT_WINDOW.startHour && hour < CONTACT_WINDOW.endHour;
};

/** Próximo início da janela (para reagendar um envio que caiu fora dela). São Paulo é UTC−3 o ano todo. */
export const nextContactWindowStart = (now: Date): Date => {
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(now.getTime() + offset * 86_400_000);
    const { date, weekday } = saoPauloParts(day);
    if (!(CONTACT_WINDOW.days as readonly number[]).includes(weekday)) continue;
    const start = new Date(`${date}T${String(CONTACT_WINDOW.startHour).padStart(2, '0')}:00:00-03:00`);
    if (start > now) return start;
    if (offset === 0 && insideContactWindow(now)) return now;
  }
  return new Date(now.getTime() + 86_400_000);
};

export const todayInSaoPaulo = (now: Date) => saoPauloParts(now).date;
