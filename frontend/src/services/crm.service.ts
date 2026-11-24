import { financePost as post } from './finance-accounts.service';

// Segmentação Ouro/Prata/Bronze, lista de clientes, consentimento e campanhas (/website/crm/*).

export type Segment = 'gold' | 'silver' | 'bronze';
export type SegmentOrNone = Segment | 'none';
export type Movement = 'new' | 'up' | 'down' | 'kept';
export type Consent = 'opt_in' | 'opt_out' | 'unknown';
export type Channel = 'eligible' | 'no_opt_in' | 'opt_out' | 'invalid_phone';
export type ClientSort = 'position' | 'score' | 'revenue' | 'orders' | 'last_purchase' | 'name';
export type Objective = 'reactivation' | 'promotion' | 'launch' | 'loyalty' | 'service_notice';
export type TemplateVariable = 'first_name' | 'full_name' | 'segment';
export type CampaignStatus = 'draft' | 'approved' | 'sending' | 'done' | 'cancelled';
export type RecipientStatus = 'eligible' | 'skipped' | 'queued' | 'sent' | 'failed' | 'cancelled';
export type SkipReason = 'invalid_phone' | 'duplicate_phone' | 'opt_out' | 'no_opt_in' | 'cooldown' | 'inactive';

/** Mesmos nomes de campo do backend (vão no corpo como estão). */
export interface ClientFilters {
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
  min_days_since?: number | null;
  max_days_since?: number | null;
  purchased_from?: string | null;
  purchased_to?: string | null;
  only_contactable?: boolean;
}

export interface SegmentMetrics {
  segment: SegmentOrNone;
  clients: number;
  buyers: number;
  revenue: number;
  profit: number;
  orders: number;
  units: number;
  distinctProducts: number;
  marginPct: number | null;
  avgTicket: number | null;
  avgPrice: number | null;
  shareRevenuePct: number | null;
  shareOrdersPct: number | null;
  shareClientsPct: number | null;
}

export interface SegmentRun {
  id: number;
  referenceDate: string;
  trigger: 'schedule' | 'manual';
  triggeredByEmail: string | null;
  clients: number;
  gold: number;
  silver: number;
  bronze: number;
  withoutPurchase: number;
  replaced: number;
  durationMs: number;
  createdAt: string;
}

export interface CrmOverview {
  referenceDate: string | null;
  period: { startDate: string | null; endDate: string };
  snapshotDates: string[];
  lastRun: SegmentRun | null;
  segments: SegmentMetrics[];
  totals: SegmentMetrics;
  reconciliation: { revenue: number; orders: number; matches: boolean };
}

export interface HistoryPoint {
  referenceDate: string;
  segment: Segment;
  clients: number;
  revenue: number;
  up: number;
  down: number;
  kept: number;
  new: number;
}

export interface TransitionCell {
  from: SegmentOrNone;
  to: SegmentOrNone;
  clients: number;
  revenue: number;
  profit: number;
}

export interface TransitionMatrix {
  fromDate: string;
  toDate: string;
  cells: TransitionCell[];
  upgrades: number;
  downgrades: number;
  kept: number;
  entered: number;
  groups: { group: 'up' | 'down' | 'kept' | 'new'; clients: number; revenue: number; profit: number }[];
}

export interface CrmClient {
  clientId: number;
  name: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  segment: SegmentOrNone;
  previousSegment: Segment | null;
  movement: Movement | null;
  score: number | null;
  position: number | null;
  baseSize: number | null;
  revenue: number;
  orders: number;
  profit: number;
  firstPurchase: string | null;
  lastPurchase: string | null;
  daysSinceLast: number | null;
  consent: Consent;
  consentUpdatedAt: string | null;
  channel: Channel;
}

export interface ClientTimeline {
  client: { clientId: number; name: string; phone: string | null };
  snapshots: {
    referenceDate: string;
    segment: Segment;
    previousSegment: Segment | null;
    movement: Movement;
    score: number;
    position: number;
    baseSize: number;
    revenue: number;
    orders: number;
  }[];
  consents: { status: 'opt_in' | 'opt_out'; source: string; note: string | null; createdAt: string; userEmail: string | null }[];
  messages: { campaignId: number; campaign: string; status: RecipientStatus; skipReason: SkipReason | null; error: string | null; queuedAt: string | null; sentAt: string | null }[];
}

export interface CrmSettings {
  dispatchEnabled: boolean;
  insideContactWindow: boolean;
  contactWindow: { startHour: number; endHour: number; days: number[] };
  objectives: { key: Objective; label: string; category: 'marketing' | 'utility' }[];
}

export interface AudienceCounts {
  total: number;
  eligible: number;
  skipped: Record<SkipReason, number>;
}

export interface AudiencePreview extends AudienceCounts {
  referenceDate: string | null;
  sample: { clientId: number; name: string; phone: string; segment: SegmentOrNone | null; variables: string[] }[];
}

export interface Campaign {
  id: number;
  name: string;
  objective: Objective;
  category: 'marketing' | 'utility';
  templateName: string;
  templateLanguage: string;
  templateVariables: TemplateVariable[];
  filters: ClientFilters;
  referenceDate: string;
  requireOptIn: boolean;
  cooldownDays: number;
  status: CampaignStatus;
  notes: string | null;
  createdAt: string;
  createdByEmail: string | null;
  approvedAt: string | null;
  approvedByEmail: string | null;
  launchedAt: string | null;
  finishedAt: string | null;
  cancelledAt: string | null;
  counts: Record<RecipientStatus, number>;
}

export interface CampaignRecipient {
  id: number;
  clientId: number;
  name: string;
  phone: string;
  segment: Segment | null;
  status: RecipientStatus;
  skipReason: SkipReason | null;
  variables: string[];
  error: string | null;
  queuedAt: string | null;
  sentAt: string | null;
}

export interface CampaignInput {
  name: string;
  objective: Objective;
  templateName: string;
  templateLanguage: string;
  templateVariables: TemplateVariable[];
  filters: ClientFilters;
  requireOptIn: boolean;
  cooldownDays: number;
  notes: string | null;
}

type Row = Record<string, unknown>;
const n = (value: unknown) => Number(value ?? 0) || 0;
const nOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const text = (value: unknown) => String(value ?? '');
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
const strings = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

const toMetrics = (row: Row): SegmentMetrics => ({
  segment: text(row.segment) as SegmentOrNone,
  clients: n(row.clients),
  buyers: n(row.buyers),
  revenue: n(row.revenue),
  profit: n(row.profit),
  orders: n(row.orders),
  units: n(row.units),
  distinctProducts: n(row.distinct_products),
  marginPct: nOrNull(row.margin_pct),
  avgTicket: nOrNull(row.avg_ticket),
  avgPrice: nOrNull(row.avg_price),
  shareRevenuePct: nOrNull(row.share_revenue_pct),
  shareOrdersPct: nOrNull(row.share_orders_pct),
  shareClientsPct: nOrNull(row.share_clients_pct)
});

const toRun = (row: Row): SegmentRun => ({
  id: n(row.id),
  referenceDate: text(row.reference_date),
  trigger: row.trigger === 'schedule' ? 'schedule' : 'manual',
  triggeredByEmail: textOrNull(row.triggered_by_email),
  clients: n(row.clients),
  gold: n(row.gold),
  silver: n(row.silver),
  bronze: n(row.bronze),
  withoutPurchase: n(row.without_purchase),
  replaced: n(row.replaced),
  durationMs: n(row.duration_ms),
  createdAt: text(row.created_at)
});

const toClient = (row: Row): CrmClient => ({
  clientId: n(row.client_id),
  name: text(row.name),
  phone: textOrNull(row.phone),
  email: textOrNull(row.email),
  isActive: row.is_active !== false,
  segment: text(row.segment) as SegmentOrNone,
  previousSegment: textOrNull(row.previous_segment) as Segment | null,
  movement: textOrNull(row.movement) as Movement | null,
  score: nOrNull(row.score),
  position: nOrNull(row.position),
  baseSize: nOrNull(row.base_size),
  revenue: n(row.revenue),
  orders: n(row.orders),
  profit: n(row.profit),
  firstPurchase: textOrNull(row.first_purchase),
  lastPurchase: textOrNull(row.last_purchase),
  daysSinceLast: nOrNull(row.days_since_last),
  consent: (textOrNull(row.consent) ?? 'unknown') as Consent,
  consentUpdatedAt: textOrNull(row.consent_updated_at),
  channel: text(row.channel) as Channel
});

const toCampaign = (row: Row): Campaign => {
  const counts = (row.counts ?? {}) as Row;
  return {
    id: n(row.id),
    name: text(row.name),
    objective: text(row.objective) as Objective,
    category: row.category === 'utility' ? 'utility' : 'marketing',
    templateName: text(row.template_name),
    templateLanguage: text(row.template_language),
    templateVariables: strings(row.template_variables) as TemplateVariable[],
    filters: (row.filters ?? {}) as ClientFilters,
    referenceDate: text(row.reference_date),
    requireOptIn: row.require_opt_in !== false,
    cooldownDays: n(row.cooldown_days),
    status: text(row.status) as CampaignStatus,
    notes: textOrNull(row.notes),
    createdAt: text(row.created_at),
    createdByEmail: textOrNull(row.created_by_email),
    approvedAt: textOrNull(row.approved_at),
    approvedByEmail: textOrNull(row.approved_by_email),
    launchedAt: textOrNull(row.launched_at),
    finishedAt: textOrNull(row.finished_at),
    cancelledAt: textOrNull(row.cancelled_at),
    counts: {
      eligible: n(counts.eligible),
      skipped: n(counts.skipped),
      queued: n(counts.queued),
      sent: n(counts.sent),
      failed: n(counts.failed),
      cancelled: n(counts.cancelled)
    }
  };
};

const toCounts = (data: Row | null): AudienceCounts => {
  const skipped = (data?.skipped ?? {}) as Row;
  return {
    total: n(data?.total),
    eligible: n(data?.eligible),
    skipped: {
      invalid_phone: n(skipped.invalid_phone),
      duplicate_phone: n(skipped.duplicate_phone),
      opt_out: n(skipped.opt_out),
      no_opt_in: n(skipped.no_opt_in),
      cooldown: n(skipped.cooldown),
      inactive: n(skipped.inactive)
    }
  };
};

// ── Painel ────────────────────────────────────────────────────────────────────

export const getCrmOverview = async (query: { referenceDate: string | null; startDate: string | null; endDate: string | null }): Promise<CrmOverview> => {
  const data = await post(
    '/crm/get_overview',
    { reference_date: query.referenceDate, start_date: query.startDate, end_date: query.endDate },
    'Falha ao carregar a segmentação.'
  );
  const period = (data?.period ?? {}) as Row;
  return {
    referenceDate: textOrNull(data?.reference_date),
    period: { startDate: textOrNull(period.start_date), endDate: text(period.end_date) },
    snapshotDates: strings(data?.snapshot_dates),
    lastRun: data?.last_run ? toRun(data.last_run as Row) : null,
    segments: rows(data?.segments).map(toMetrics),
    totals: toMetrics((data?.totals ?? {}) as Row),
    reconciliation: {
      revenue: n((data?.reconciliation as Row | undefined)?.revenue),
      orders: n((data?.reconciliation as Row | undefined)?.orders),
      matches: (data?.reconciliation as Row | undefined)?.matches === true
    }
  };
};

export const getCrmHistory = async (startDate: string, endDate: string, granularity: 'day' | 'week' | 'month'): Promise<HistoryPoint[]> => {
  const data = await post('/crm/get_history', { start_date: startDate, end_date: endDate, granularity }, 'Falha ao carregar o histórico.');
  return rows(data?.points).map((row) => ({
    referenceDate: text(row.reference_date),
    segment: text(row.segment) as Segment,
    clients: n(row.clients),
    revenue: n(row.revenue),
    up: n(row.up),
    down: n(row.down),
    kept: n(row.kept),
    new: n(row.new)
  }));
};

export const getCrmTransitions = async (fromDate: string, toDate: string): Promise<TransitionMatrix> => {
  const data = await post('/crm/get_transitions', { from_date: fromDate, to_date: toDate }, 'Falha ao carregar a movimentação.');
  return {
    fromDate: text(data?.from_date),
    toDate: text(data?.to_date),
    cells: rows(data?.cells).map((row) => ({
      from: text(row.from) as SegmentOrNone,
      to: text(row.to) as SegmentOrNone,
      clients: n(row.clients),
      revenue: n(row.revenue),
      profit: n(row.profit)
    })),
    upgrades: n(data?.upgrades),
    downgrades: n(data?.downgrades),
    kept: n(data?.kept),
    entered: n(data?.entered),
    groups: rows(data?.groups).map((row) => ({
      group: text(row.group) as 'up' | 'down' | 'kept' | 'new',
      clients: n(row.clients),
      revenue: n(row.revenue),
      profit: n(row.profit)
    }))
  };
};

export const getCrmRuns = async (): Promise<SegmentRun[]> => {
  const data = await post('/crm/list_runs', {}, 'Falha ao carregar as execuções.');
  return rows(data?.runs).map(toRun);
};

export const recomputeSegments = async (referenceDate: string | null): Promise<SegmentRun> => {
  const data = await post('/crm/recompute_segments', { reference_date: referenceDate }, 'Falha ao recalcular a segmentação.');
  const run = (data?.run ?? {}) as Row;
  return toRun({ ...run, id: run.run_id });
};

// ── Lista ─────────────────────────────────────────────────────────────────────

export interface ClientListParams {
  filters: ClientFilters;
  sort: ClientSort;
  direction: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export const listCrmClients = async ({ filters, sort, direction, page, pageSize }: ClientListParams) => {
  const data = await post('/crm/list_clients', { filters, sort, direction, page, page_size: pageSize }, 'Falha ao carregar os clientes.');
  return { total: n(data?.total), referenceDate: textOrNull(data?.reference_date), clients: rows(data?.clients).map(toClient) };
};

export const exportCrmClients = async (params: { filters: ClientFilters; sort: ClientSort; direction: 'asc' | 'desc'; format: 'xlsx' | 'csv' }) => {
  const data = await post('/crm/export_clients', params, 'Falha ao exportar os clientes.');
  return { referenceDate: textOrNull(data?.reference_date), clients: rows(data?.clients).map(toClient) };
};

export const getClientTimeline = async (clientId: number): Promise<ClientTimeline> => {
  const data = await post('/crm/get_client_timeline', { client_id: clientId }, 'Falha ao carregar o histórico do cliente.');
  const client = (data?.client ?? {}) as Row;
  return {
    client: { clientId: n(client.client_id), name: text(client.name), phone: textOrNull(client.phone) },
    snapshots: rows(data?.snapshots).map((row) => ({
      referenceDate: text(row.reference_date),
      segment: text(row.segment) as Segment,
      previousSegment: textOrNull(row.previous_segment) as Segment | null,
      movement: text(row.movement) as Movement,
      score: n(row.score),
      position: n(row.position),
      baseSize: n(row.base_size),
      revenue: n(row.revenue),
      orders: n(row.orders)
    })),
    consents: rows(data?.consents).map((row) => ({
      status: row.whatsapp_marketing === 'opt_out' ? 'opt_out' : 'opt_in',
      source: text(row.source),
      note: textOrNull(row.note),
      createdAt: text(row.created_at),
      userEmail: textOrNull(row.user_email)
    })),
    messages: rows(data?.messages).map((row) => ({
      campaignId: n(row.campaign_id),
      campaign: text(row.campaign),
      status: text(row.status) as RecipientStatus,
      skipReason: textOrNull(row.skip_reason) as SkipReason | null,
      error: textOrNull(row.error),
      queuedAt: textOrNull(row.queued_at),
      sentAt: textOrNull(row.sent_at)
    }))
  };
};

export const saveClientConsent = async (clientId: number, status: 'opt_in' | 'opt_out', note: string | null) => {
  await post('/crm/save_client_consent', { client_id: clientId, status, note }, 'Falha ao salvar o consentimento.');
};

// ── Campanhas ─────────────────────────────────────────────────────────────────

export const getCrmSettings = async (): Promise<CrmSettings> => {
  const data = await post('/crm/get_settings', {}, 'Falha ao carregar as configurações de campanha.');
  const window = (data?.contact_window ?? {}) as Row;
  return {
    dispatchEnabled: data?.dispatch_enabled === true,
    insideContactWindow: data?.inside_contact_window === true,
    contactWindow: { startHour: n(window.startHour), endHour: n(window.endHour), days: Array.isArray(window.days) ? window.days.map(Number) : [] },
    objectives: rows(data?.objectives).map((row) => ({
      key: text(row.key) as Objective,
      label: text(row.label),
      category: row.category === 'utility' ? 'utility' : 'marketing'
    }))
  };
};

const audienceBody = (input: Pick<CampaignInput, 'filters' | 'requireOptIn' | 'cooldownDays' | 'templateVariables'>) => ({
  filters: input.filters,
  require_opt_in: input.requireOptIn,
  cooldown_days: input.cooldownDays,
  template_variables: input.templateVariables
});

export const previewAudience = async (input: Pick<CampaignInput, 'filters' | 'requireOptIn' | 'cooldownDays' | 'templateVariables'>): Promise<AudiencePreview> => {
  const data = await post('/crm/preview_audience', audienceBody(input), 'Falha ao calcular o público.');
  return {
    ...toCounts(data),
    referenceDate: textOrNull(data?.reference_date),
    sample: rows(data?.sample).map((row) => ({
      clientId: n(row.client_id),
      name: text(row.name),
      phone: text(row.phone),
      segment: textOrNull(row.segment) as SegmentOrNone | null,
      variables: strings(row.variables)
    }))
  };
};

export const createCampaign = async (input: CampaignInput) => {
  const data = await post(
    '/crm/create_campaign',
    {
      ...audienceBody(input),
      name: input.name,
      objective: input.objective,
      template_name: input.templateName,
      template_language: input.templateLanguage,
      notes: input.notes
    },
    'Falha ao criar a campanha.'
  );
  return { campaignId: n(data?.campaign_id), ...toCounts(data) };
};

export const listCampaigns = async (): Promise<Campaign[]> => {
  const data = await post('/crm/list_campaigns', {}, 'Falha ao carregar as campanhas.');
  return rows(data?.campaigns).map(toCampaign);
};

export const getCampaign = async (id: number, status: RecipientStatus | null) => {
  const data = await post('/crm/get_campaign', { id, status }, 'Falha ao carregar a campanha.');
  return {
    campaign: toCampaign((data?.campaign ?? {}) as Row),
    dispatchEnabled: data?.dispatch_enabled === true,
    recipients: rows(data?.recipients).map(
      (row): CampaignRecipient => ({
        id: n(row.id),
        clientId: n(row.client_id),
        name: text(row.name),
        phone: text(row.phone),
        segment: textOrNull(row.segment) as Segment | null,
        status: text(row.status) as RecipientStatus,
        skipReason: textOrNull(row.skip_reason) as SkipReason | null,
        variables: strings(row.variables),
        error: textOrNull(row.error),
        queuedAt: textOrNull(row.queued_at),
        sentAt: textOrNull(row.sent_at)
      })
    )
  };
};

export const approveCampaign = (id: number) => post('/crm/approve_campaign', { id }, 'Falha ao aprovar a campanha.');

export const launchCampaign = async (id: number) => {
  const data = await post('/crm/launch_campaign', { id }, 'Falha ao enviar a campanha.');
  return { queued: n(data?.queued), insideContactWindow: data?.inside_contact_window === true };
};

export const cancelCampaign = (id: number) => post('/crm/cancel_campaign', { id }, 'Falha ao cancelar a campanha.');
