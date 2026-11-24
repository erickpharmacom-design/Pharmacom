import type { Pool } from 'pg';
import {
  RULE_VERSION,
  type AudienceCandidate,
  type AudienceRecipient,
  type Category,
  type ClientFilters,
  type ClientSort,
  type Consent,
  type Movement,
  type Objective,
  type Segment,
  type SegmentMetricsRow,
  type SegmentOrNone,
  type TemplateVariable,
  type TransitionRow,
} from './segments.js';

const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';

// CMV pelo custo gravado no item (PEPS); sem custo gravado, o do cadastro. Como na DRE e no RFM.
const ITEMS_OF = (salesCte: string) => `
  select s.client_id, s.sale_order_id, soi.product_id, soi.quantity,
         coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0)) as cmv,
         coalesce(pr.is_service, false) as is_service
    from ${salesCte} s
    join orders.sale_order_items soi on soi.sale_order_id = s.sale_order_id
    left join catalog.products pr on pr.id = soi.product_id`;

/** Data do snapshot pedido ou, sem ela, o mais recente da regra vigente. */
const REF_DATE = (param: string) =>
  `coalesce(${param}::date, (select max(reference_date) from crm.client_segments where rule_version = '${RULE_VERSION}'))`;

export interface SegmentRun {
  id: number;
  reference_date: string;
  rule_version: string;
  trigger: 'schedule' | 'manual';
  triggered_by_email: string | null;
  clients: number;
  gold: number;
  silver: number;
  bronze: number;
  without_purchase: number;
  replaced: number;
  duration_ms: number;
  created_at: string;
}

export interface ComputeResult {
  run_id: number;
  reference_date: string;
  clients: number;
  gold: number;
  silver: number;
  bronze: number;
  without_purchase: number;
  replaced: number;
}

export interface SummaryQuery {
  referenceDate: string | null;
  startDate: string;
  endDate: string;
}

export interface SummaryData {
  reference_date: string | null;
  rows: SegmentMetricsRow[];
  total_distinct_products: number;
  /** Totais direto de orders.v_paid_sales no período, para conferir com a soma dos segmentos. */
  reconciliation: { revenue: number; orders: number };
}

export interface HistoryPoint {
  reference_date: string;
  segment: Segment;
  clients: number;
  revenue: number;
  up: number;
  down: number;
  kept: number;
  new: number;
}

export interface ClientListRow {
  client_id: number;
  name: string;
  phone: string | null;
  email: string | null;
  is_active: boolean;
  segment: SegmentOrNone;
  previous_segment: Segment | null;
  movement: Movement | null;
  score: number | null;
  position: number | null;
  base_size: number | null;
  revenue: number;
  orders: number;
  profit: number;
  first_purchase: string | null;
  last_purchase: string | null;
  days_since_last: number | null;
  consent: Consent;
  consent_updated_at: string | null;
}

export interface ClientListQuery {
  filters: ClientFilters;
  sort: ClientSort;
  direction: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export interface TimelineEntry {
  reference_date: string;
  segment: Segment;
  previous_segment: Segment | null;
  movement: Movement;
  score: number;
  position: number;
  base_size: number;
  revenue: number;
  orders: number;
}

export interface ClientTimeline {
  client: { client_id: number; name: string; phone: string | null } | null;
  snapshots: TimelineEntry[];
  consents: Array<{ whatsapp_marketing: 'opt_in' | 'opt_out'; source: string; note: string | null; created_at: string; user_email: string | null }>;
  messages: Array<{ campaign_id: number; campaign: string; status: string; skip_reason: string | null; error: string | null; queued_at: string | null; sent_at: string | null }>;
}

export interface CampaignInput {
  name: string;
  objective: Objective;
  category: Category;
  template_name: string;
  template_language: string;
  template_variables: TemplateVariable[];
  filters: ClientFilters;
  reference_date: string;
  require_opt_in: boolean;
  cooldown_days: number;
  notes: string | null;
}

export type CampaignStatus = 'draft' | 'approved' | 'sending' | 'done' | 'cancelled';

export interface CampaignRow extends Omit<CampaignInput, 'notes'> {
  id: number;
  rule_version: string;
  status: CampaignStatus;
  notes: string | null;
  created_at: string;
  created_by_email: string | null;
  approved_at: string | null;
  approved_by_email: string | null;
  launched_at: string | null;
  finished_at: string | null;
  cancelled_at: string | null;
  counts: Record<'eligible' | 'skipped' | 'queued' | 'sent' | 'failed' | 'cancelled', number>;
}

export interface CampaignRecipientRow {
  id: number;
  client_id: number;
  name: string;
  phone: string;
  segment: string | null;
  status: string;
  skip_reason: string | null;
  variables: string[];
  error: string | null;
  queued_at: string | null;
  sent_at: string | null;
}

export interface RecipientForSend {
  id: number;
  campaign_id: number;
  campaign_status: CampaignStatus;
  campaign_name: string;
  category: Category;
  template_name: string;
  template_language: string;
  client_id: number;
  name: string;
  phone: string;
  segment: string | null;
  variables: string[];
  status: string;
  consent: Consent;
}

export interface CrmRepository {
  computeSegments(referenceDate: string, trigger: 'schedule' | 'manual', userId: string | null): Promise<ComputeResult>;
  listRuns(limit: number): Promise<SegmentRun[]>;
  snapshotDates(): Promise<string[]>;
  summary(query: SummaryQuery): Promise<SummaryData>;
  history(query: { startDate: string; endDate: string; granularity: 'day' | 'week' | 'month' }): Promise<HistoryPoint[]>;
  transitions(query: { fromDate: string; toDate: string }): Promise<TransitionRow[]>;
  listClients(query: ClientListQuery): Promise<{ rows: ClientListRow[]; total: number; reference_date: string | null }>;
  clientTimeline(clientId: number): Promise<ClientTimeline>;
  saveConsent(input: { clientId: number; status: 'opt_in' | 'opt_out'; source: 'manual' | 'hyperflow'; note: string | null; userId: string | null }): Promise<boolean>;
  /** Opt-out vindo do WhatsApp: todos os clientes com esse telefone. Devolve quantos clientes. */
  optOutByPhone(phoneDigits: string, note: string | null): Promise<number>;
  audienceCandidates(filters: ClientFilters): Promise<{ reference_date: string | null; candidates: AudienceCandidate[] }>;
  /** Clientes que receberam (ou estão para receber) campanha de marketing nos últimos dias. */
  recentlyMessaged(days: number): Promise<Set<number>>;
  createCampaign(input: CampaignInput, recipients: AudienceRecipient[], userId: string): Promise<number>;
  listCampaigns(): Promise<CampaignRow[]>;
  getCampaign(id: number): Promise<CampaignRow | null>;
  campaignRecipients(id: number, status: string | null, limit: number): Promise<CampaignRecipientRow[]>;
  approveCampaign(id: number, userId: string): Promise<boolean>;
  /** Marca como na fila os elegíveis (revendo o opt-out na hora) e devolve os ids para enfileirar. */
  launchCampaign(id: number, userId: string): Promise<number[] | null>;
  cancelCampaign(id: number, userId: string): Promise<boolean>;
  recipientForSend(recipientId: number): Promise<RecipientForSend | null>;
  markRecipient(recipientId: number, status: 'sent' | 'failed' | 'cancelled' | 'skipped', detail: { error?: string | null; skipReason?: string | null }): Promise<void>;
  finishCampaignIfDone(campaignId: number): Promise<void>;
  audit(userId: string | null, action: 'create' | 'edit' | 'delete', entity: string, entityId: string, details: Record<string, unknown>): Promise<void>;
}

// ── Filtros da lista ─────────────────────────────────────────────────────────

const SORT_SQL: Record<ClientSort, string> = {
  position: 'position',
  score: 'score',
  revenue: 'revenue',
  orders: 'orders',
  last_purchase: 'last_purchase',
  name: 'lower(name)',
};

const CLIENT_BASE = (refParam: string) => `
  with ref as (select ${REF_DATE(refParam)} as d),
  cur as (
    select cs.* from crm.client_segments cs
     where cs.rule_version = '${RULE_VERSION}' and cs.reference_date = (select d from ref)
  ),
  base as (
    select c.id::int as client_id,
           coalesce(nullif(btrim(c.full_name), ''), 'Cliente sem nome') as name,
           c.phone,
           c.email,
           c.is_active,
           regexp_replace(coalesce(c.phone, ''), '\\D', '', 'g') as phone_digits,
           coalesce(cur.segment, 'none') as segment,
           cur.previous_segment,
           cur.movement,
           cur.score::float8 as score,
           cur.position,
           cur.base_size,
           coalesce(cur.revenue, 0)::float8 as revenue,
           coalesce(cur.orders, 0) as orders,
           coalesce(cur.profit, 0)::float8 as profit,
           cur.first_purchase,
           cur.last_purchase,
           ((select d from ref) - cur.last_purchase) as days_since_last,
           coalesce(cc.whatsapp_marketing, 'unknown') as consent,
           cc.updated_at as consent_updated_at
      from contacts.clients c
      left join cur on cur.client_id = c.id
      left join crm.client_consents cc on cc.client_id = c.id
     where (select d from ref) is null or c.created_at::date <= (select d from ref) or cur.client_id is not null
  )`;

/** WHERE da lista a partir dos filtros (valores sempre como parâmetro). */
export function clientWhere(filters: ClientFilters, params: unknown[]): string {
  const conditions: string[] = [];
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (filters.segments?.length) conditions.push(`segment = any(${add(filters.segments)}::text[])`);
  if (filters.previous_segments?.length) {
    const wantsNone = filters.previous_segments.includes('none');
    const named = filters.previous_segments.filter((segment) => segment !== 'none');
    const parts = [];
    if (named.length) parts.push(`previous_segment = any(${add(named)}::text[])`);
    if (wantsNone) parts.push(`(previous_segment is null and segment <> 'none')`);
    conditions.push(`(${parts.join(' or ')})`);
  }
  if (filters.movements?.length) conditions.push(`movement = any(${add(filters.movements)}::text[])`);
  if (filters.consents?.length) conditions.push(`consent = any(${add(filters.consents)}::text[])`);
  if (filters.search?.trim()) {
    const term = filters.search.trim();
    const digits = term.replace(/\D/g, '');
    const byName = `name ilike ${add(`%${term}%`)}`;
    conditions.push(digits.length >= 4 ? `(${byName} or phone_digits like ${add(`%${digits}%`)})` : byName);
  }
  if (filters.min_revenue != null) conditions.push(`revenue >= ${add(filters.min_revenue)}`);
  if (filters.max_revenue != null) conditions.push(`revenue <= ${add(filters.max_revenue)}`);
  if (filters.min_orders != null) conditions.push(`orders >= ${add(filters.min_orders)}`);
  if (filters.max_orders != null) conditions.push(`orders <= ${add(filters.max_orders)}`);
  if (filters.min_days_since != null) conditions.push(`days_since_last >= ${add(filters.min_days_since)}`);
  if (filters.max_days_since != null) conditions.push(`days_since_last <= ${add(filters.max_days_since)}`);
  if (filters.purchased_from || filters.purchased_to) {
    const from = add(filters.purchased_from ?? '1900-01-01');
    const to = add(filters.purchased_to ?? '2999-12-31');
    conditions.push(
      `exists (select 1 from orders.v_paid_sales ps where ps.client_id = base.client_id and ps.sale_date between ${from}::date and ${to}::date)`,
    );
  }
  if (filters.only_contactable) {
    conditions.push(`is_active and consent <> 'opt_out' and length(phone_digits) between 10 and 13`);
  }
  return conditions.length ? `where ${conditions.join(' and ')}` : '';
}

const toDateText = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : value == null ? null : String(value).slice(0, 10));

const mapClient = (row: Record<string, unknown>): ClientListRow => ({
  client_id: Number(row.client_id),
  name: String(row.name),
  phone: (row.phone as string | null) ?? null,
  email: (row.email as string | null) ?? null,
  is_active: row.is_active !== false,
  segment: row.segment as SegmentOrNone,
  previous_segment: (row.previous_segment as Segment | null) ?? null,
  movement: (row.movement as Movement | null) ?? null,
  score: row.score == null ? null : Number(row.score),
  position: row.position == null ? null : Number(row.position),
  base_size: row.base_size == null ? null : Number(row.base_size),
  revenue: Number(row.revenue ?? 0),
  orders: Number(row.orders ?? 0),
  profit: Number(row.profit ?? 0),
  first_purchase: toDateText(row.first_purchase),
  last_purchase: toDateText(row.last_purchase),
  days_since_last: row.days_since_last == null ? null : Number(row.days_since_last),
  consent: row.consent as Consent,
  consent_updated_at: row.consent_updated_at ? new Date(row.consent_updated_at as string).toISOString() : null,
});

const CAMPAIGN_SELECT = `
  select c.id::int, c.name, c.objective, c.category, c.template_name, c.template_language, c.template_variables,
         c.filters, to_char(c.reference_date, 'YYYY-MM-DD') as reference_date, c.rule_version, c.require_opt_in,
         c.cooldown_days, c.status, c.notes, c.created_at, uc.email as created_by_email, c.approved_at,
         ua.email as approved_by_email, c.launched_at, c.finished_at, c.cancelled_at,
         jsonb_build_object(
           'eligible', count(r.id) filter (where r.status = 'eligible'),
           'skipped', count(r.id) filter (where r.status = 'skipped'),
           'queued', count(r.id) filter (where r.status = 'queued'),
           'sent', count(r.id) filter (where r.status = 'sent'),
           'failed', count(r.id) filter (where r.status = 'failed'),
           'cancelled', count(r.id) filter (where r.status = 'cancelled')
         ) as counts
    from crm.campaigns c
    left join crm.campaign_recipients r on r.campaign_id = c.id
    left join sessions_hub.users uc on uc.id = c.created_by
    left join sessions_hub.users ua on ua.id = c.approved_by`;
const CAMPAIGN_GROUP = 'group by c.id, uc.email, ua.email';

export function createPgCrmRepository(db: Pick<Pool, 'query'>): CrmRepository {
  return {
    async computeSegments(referenceDate, trigger, userId) {
      const { rows } = await db.query<{ result: ComputeResult }>('select crm.compute_client_segments($1::date, $2, $3, $4::uuid) as result', [
        referenceDate,
        RULE_VERSION,
        trigger,
        userId,
      ]);
      return rows[0].result;
    },

    async listRuns(limit) {
      const { rows } = await db.query<SegmentRun>(
        `select r.id::int, to_char(r.reference_date, 'YYYY-MM-DD') as reference_date, r.rule_version, r.trigger,
                u.email as triggered_by_email, r.clients, r.gold, r.silver, r.bronze, r.without_purchase, r.replaced,
                r.duration_ms, r.created_at
           from crm.segment_runs r
           left join sessions_hub.users u on u.id = r.triggered_by
          order by r.created_at desc, r.id desc
          limit $1`,
        [limit],
      );
      return rows;
    },

    async snapshotDates() {
      const { rows } = await db.query<{ d: string }>(
        `select distinct to_char(reference_date, 'YYYY-MM-DD') as d from crm.client_segments
          where rule_version = $1 order by d desc`,
        [RULE_VERSION],
      );
      return rows.map((row) => row.d);
    },

    async summary({ referenceDate, startDate, endDate }) {
      const { rows } = await db.query<{ ref: string | null; data: SegmentMetricsRow[]; products: number; recon_revenue: number; recon_orders: number }>(
        `with ref as (select ${REF_DATE('$1')} as d),
         seg as (
           select client_id, segment from crm.client_segments
            where rule_version = '${RULE_VERSION}' and reference_date = (select d from ref)
         ),
         members as (
           -- Segmento de cada cliente na data do snapshot; sem classificação = sem compra até a data.
           select c.id as client_id, coalesce(s.segment, 'none') as segment
             from contacts.clients c
             left join seg s on s.client_id = c.id
            where c.is_active or s.client_id is not null
               or exists (select 1 from orders.v_paid_sales ps where ps.client_id = c.id and ps.sale_date between $2::date and $3::date)
         ),
         sales as (
           select ps.sale_order_id, ps.client_id, coalesce(ps.total_amount, 0) as amount
             from orders.v_paid_sales ps
            where ps.sale_date between $2::date and $3::date
         ),
         items as (${ITEMS_OF('sales')}),
         order_cmv as (select sale_order_id, sum(cmv) as cmv from items group by sale_order_id),
         per_sales as (
           select m.segment,
                  count(distinct s.client_id) as buyers,
                  sum(s.amount) as revenue,
                  sum(s.amount - coalesce(oc.cmv, 0)) as profit,
                  count(distinct s.sale_order_id) as orders
             from sales s
             join members m on m.client_id = s.client_id
             left join order_cmv oc on oc.sale_order_id = s.sale_order_id
            group by m.segment
         ),
         per_items as (
           select m.segment,
                  coalesce(sum(i.quantity) filter (where not i.is_service), 0) as units,
                  count(distinct i.product_id) filter (where not i.is_service) as products
             from items i
             join members m on m.client_id = i.client_id
            group by m.segment
         ),
         per_members as (select segment, count(*) as clients from members group by segment)
         select to_char((select d from ref), 'YYYY-MM-DD') as ref,
                coalesce((
                  select jsonb_agg(jsonb_build_object(
                           'segment', pm.segment,
                           'clients', pm.clients,
                           'buyers', coalesce(ps.buyers, 0),
                           'revenue', round(coalesce(ps.revenue, 0), 2),
                           'profit', round(coalesce(ps.profit, 0), 2),
                           'orders', coalesce(ps.orders, 0),
                           'units', coalesce(pi.units, 0),
                           'distinct_products', coalesce(pi.products, 0)))
                    from per_members pm
                    left join per_sales ps on ps.segment = pm.segment
                    left join per_items pi on pi.segment = pm.segment
                ), '[]'::jsonb) as data,
                (select count(distinct product_id) from items where not is_service)::int as products,
                (select round(coalesce(sum(amount), 0), 2) from sales)::float8 as recon_revenue,
                (select count(distinct sale_order_id) from sales)::int as recon_orders`,
        [referenceDate, startDate, endDate],
      );
      const row = rows[0];
      return {
        reference_date: row.ref,
        rows: row.data.map((item) => ({
          ...item,
          clients: Number(item.clients),
          buyers: Number(item.buyers),
          revenue: Number(item.revenue),
          profit: Number(item.profit),
          orders: Number(item.orders),
          units: Number(item.units),
          distinct_products: Number(item.distinct_products),
        })),
        total_distinct_products: row.products,
        reconciliation: { revenue: Number(row.recon_revenue), orders: row.recon_orders },
      };
    },

    async history({ startDate, endDate, granularity }) {
      // Um ponto por período: o último snapshot de cada dia, semana ou mês.
      const { rows } = await db.query<HistoryPoint>(
        `with dates as (
           select max(reference_date) as d
             from crm.client_segments
            where rule_version = $1 and reference_date between $2::date and $3::date
            group by date_trunc($4, reference_date)
         )
         select to_char(cs.reference_date, 'YYYY-MM-DD') as reference_date, cs.segment,
                count(*)::int as clients, round(sum(cs.revenue), 2)::float8 as revenue,
                count(*) filter (where cs.movement = 'up')::int as up,
                count(*) filter (where cs.movement = 'down')::int as down,
                count(*) filter (where cs.movement = 'kept')::int as kept,
                count(*) filter (where cs.movement = 'new')::int as new
           from crm.client_segments cs
           join dates on dates.d = cs.reference_date
          where cs.rule_version = $1
          group by cs.reference_date, cs.segment
          order by cs.reference_date, cs.segment`,
        [RULE_VERSION, startDate, endDate, granularity],
      );
      return rows;
    },

    async transitions({ fromDate, toDate }) {
      const { rows } = await db.query<TransitionRow>(
        `with a as (select client_id, segment from crm.client_segments where rule_version = $1 and reference_date = $2::date),
         b as (select client_id, segment from crm.client_segments where rule_version = $1 and reference_date = $3::date),
         pairs as (
           select coalesce(a.client_id, b.client_id) as client_id,
                  coalesce(a.segment, 'none') as from_segment,
                  coalesce(b.segment, 'none') as to_segment
             from a full join b on b.client_id = a.client_id
         ),
         sales as (
           select ps.sale_order_id, ps.client_id, coalesce(ps.total_amount, 0) as amount
             from orders.v_paid_sales ps
            where ps.sale_date > $2::date and ps.sale_date <= $3::date
         ),
         items as (${ITEMS_OF('sales')}),
         order_cmv as (select sale_order_id, sum(cmv) as cmv from items group by sale_order_id),
         per_client as (
           select s.client_id, sum(s.amount) as revenue, sum(s.amount - coalesce(oc.cmv, 0)) as profit
             from sales s left join order_cmv oc on oc.sale_order_id = s.sale_order_id
            group by s.client_id
         )
         select p.from_segment as "from", p.to_segment as "to", count(*)::int as clients,
                round(coalesce(sum(pc.revenue), 0), 2)::float8 as revenue,
                round(coalesce(sum(pc.profit), 0), 2)::float8 as profit
           from pairs p
           left join per_client pc on pc.client_id = p.client_id
          group by p.from_segment, p.to_segment`,
        [RULE_VERSION, fromDate, toDate],
      );
      return rows;
    },

    async listClients({ filters, sort, direction, limit, offset }) {
      const params: unknown[] = [filters.reference_date ?? null];
      const where = clientWhere(filters, params);
      params.push(limit, offset);
      const order = `${SORT_SQL[sort]} ${direction} nulls last, client_id asc`;
      const { rows } = await db.query<Record<string, unknown>>(
        `${CLIENT_BASE('$1')}
         select base.*, count(*) over () as total, to_char((select d from ref), 'YYYY-MM-DD') as ref_date
           from base ${where}
          order by ${order}
          limit $${params.length - 1} offset $${params.length}`,
        params,
      );
      let referenceDate = rows[0]?.ref_date as string | null | undefined;
      if (referenceDate === undefined) {
        const { rows: refRows } = await db.query<{ d: string | null }>(`select to_char(${REF_DATE('$1')}, 'YYYY-MM-DD') as d`, [filters.reference_date ?? null]);
        referenceDate = refRows[0]?.d ?? null;
      }
      return { rows: rows.map(mapClient), total: Number(rows[0]?.total ?? 0), reference_date: referenceDate ?? null };
    },

    async clientTimeline(clientId) {
      const [client, snapshots, consents, messages] = await Promise.all([
        db.query<{ client_id: number; name: string; phone: string | null }>(
          `select id::int as client_id, coalesce(nullif(btrim(full_name), ''), 'Cliente sem nome') as name, phone
             from contacts.clients where id = $1`,
          [clientId],
        ),
        // Linha do tempo: as mudanças (e o snapshot mais recente), não um ponto por dia.
        db.query<TimelineEntry>(
          `select to_char(cs.reference_date, 'YYYY-MM-DD') as reference_date, cs.segment, cs.previous_segment, cs.movement,
                  cs.score::float8 as score, cs.position, cs.base_size, cs.revenue::float8 as revenue, cs.orders
             from crm.client_segments cs
            where cs.client_id = $1 and cs.rule_version = $2
              and (cs.movement <> 'kept'
                   or cs.reference_date = (select max(reference_date) from crm.client_segments where client_id = $1 and rule_version = $2))
            order by cs.reference_date desc
            limit 200`,
          [clientId, RULE_VERSION],
        ),
        db.query<ClientTimeline['consents'][number]>(
          `select e.whatsapp_marketing, e.source, e.note, e.created_at, u.email as user_email
             from crm.client_consent_events e
             left join sessions_hub.users u on u.id = e.created_by
            where e.client_id = $1
            order by e.created_at desc, e.id desc
            limit 100`,
          [clientId],
        ),
        db.query<ClientTimeline['messages'][number]>(
          `select r.campaign_id::int, c.name as campaign, r.status, r.skip_reason, r.error, r.queued_at, r.sent_at
             from crm.campaign_recipients r
             join crm.campaigns c on c.id = r.campaign_id
            where r.client_id = $1
            order by r.id desc
            limit 100`,
          [clientId],
        ),
      ]);
      return { client: client.rows[0] ?? null, snapshots: snapshots.rows, consents: consents.rows, messages: messages.rows };
    },

    async saveConsent({ clientId, status, source, note, userId }) {
      const { rowCount } = await db.query(
        `with client as (select id from contacts.clients where id = $1),
         saved as (
           insert into crm.client_consents (client_id, whatsapp_marketing, source, note, updated_by, updated_at)
           select id, $2, $3, $4, $5::uuid, now() from client
           on conflict (client_id) do update
             set whatsapp_marketing = excluded.whatsapp_marketing, source = excluded.source, note = excluded.note,
                 updated_by = excluded.updated_by, updated_at = now()
           returning client_id
         )
         insert into crm.client_consent_events (client_id, whatsapp_marketing, source, note, created_by)
         select client_id, $2, $3, $4, $5::uuid from saved`,
        [clientId, status, source, note, userId],
      );
      return (rowCount ?? 0) > 0;
    },

    async optOutByPhone(phoneDigits, note) {
      // O WhatsApp manda com DDI; o cadastro pode estar sem. Compara pelos últimos 10 dígitos (DDD + número).
      const { rowCount } = await db.query(
        `with clients as (
           select id from contacts.clients
            where length(regexp_replace(coalesce(phone, ''), '\\D', '', 'g')) >= 10
              and right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = right($1, 10)
         ),
         saved as (
           insert into crm.client_consents (client_id, whatsapp_marketing, source, note, updated_by, updated_at)
           select id, 'opt_out', 'hyperflow', $2, null, now() from clients
           on conflict (client_id) do update
             set whatsapp_marketing = 'opt_out', source = 'hyperflow', note = excluded.note, updated_by = null, updated_at = now()
           returning client_id
         )
         insert into crm.client_consent_events (client_id, whatsapp_marketing, source, note)
         select client_id, 'opt_out', 'hyperflow', $2 from saved`,
        [phoneDigits, note],
      );
      return rowCount ?? 0;
    },

    async audienceCandidates(filters) {
      const params: unknown[] = [filters.reference_date ?? null];
      const where = clientWhere(filters, params);
      const { rows } = await db.query<Record<string, unknown>>(
        `${CLIENT_BASE('$1')}
         select base.client_id, base.name, base.phone, base.segment, base.consent, base.is_active,
                to_char((select d from ref), 'YYYY-MM-DD') as ref_date
           from base ${where}
          order by position nulls last, client_id
          limit 20000`,
        params,
      );
      let referenceDate = rows[0]?.ref_date as string | null | undefined;
      if (referenceDate === undefined) {
        const { rows: refRows } = await db.query<{ d: string | null }>(`select to_char(${REF_DATE('$1')}, 'YYYY-MM-DD') as d`, [filters.reference_date ?? null]);
        referenceDate = refRows[0]?.d ?? null;
      }
      return {
        reference_date: referenceDate ?? null,
        candidates: rows.map((row) => ({
          client_id: Number(row.client_id),
          name: String(row.name),
          phone: (row.phone as string | null) ?? null,
          segment: row.segment as SegmentOrNone,
          consent: row.consent as Consent,
          is_active: row.is_active !== false,
        })),
      };
    },

    async recentlyMessaged(days) {
      if (days <= 0) return new Set();
      const { rows } = await db.query<{ client_id: number }>(
        `select distinct r.client_id::int
           from crm.campaign_recipients r
           join crm.campaigns c on c.id = r.campaign_id
          where c.category = 'marketing'
            and r.status in ('queued', 'sent')
            and coalesce(r.sent_at, r.queued_at) >= now() - make_interval(days => $1)`,
        [days],
      );
      return new Set(rows.map((row) => row.client_id));
    },

    async createCampaign(input, recipients, userId) {
      const { rows } = await db.query<{ id: number }>(
        `with campaign as (
           insert into crm.campaigns (name, objective, category, template_name, template_language, template_variables, filters,
                                      reference_date, rule_version, require_opt_in, cooldown_days, notes, created_by)
           values ($1, $2, $3, $4, $5, $6::text[], $7::jsonb, $8::date, $9, $10, $11, $12, $13::uuid)
           returning id
         ),
         recipients as (
           insert into crm.campaign_recipients (campaign_id, client_id, name, phone, segment, status, skip_reason, variables)
           select campaign.id, x.client_id, x.name, x.phone, nullif(x.segment, 'none'), x.status, x.skip_reason,
                  coalesce(array(select jsonb_array_elements_text(x.variables)), '{}')
             from campaign, jsonb_to_recordset($14::jsonb)
                    as x(client_id bigint, name text, phone text, segment text, status text, skip_reason text, variables jsonb)
           returning campaign_id
         ),
         logged as (
           ${AUDIT} select $13::uuid, 'crm', 'create', 'crm_campaign', campaign.id::text,
                  jsonb_build_object('name', $1::text, 'filters', $7::jsonb, 'recipients', jsonb_array_length($14::jsonb))
             from campaign
         )
         select id::int from campaign`,
        [
          input.name,
          input.objective,
          input.category,
          input.template_name,
          input.template_language,
          input.template_variables,
          JSON.stringify(input.filters),
          input.reference_date,
          RULE_VERSION,
          input.require_opt_in,
          input.cooldown_days,
          input.notes,
          userId,
          JSON.stringify(recipients),
        ],
      );
      return rows[0].id;
    },

    async listCampaigns() {
      const { rows } = await db.query<CampaignRow>(`${CAMPAIGN_SELECT} ${CAMPAIGN_GROUP} order by c.id desc limit 200`);
      return rows;
    },

    async getCampaign(id) {
      const { rows } = await db.query<CampaignRow>(`${CAMPAIGN_SELECT} where c.id = $1 ${CAMPAIGN_GROUP}`, [id]);
      return rows[0] ?? null;
    },

    async campaignRecipients(id, status, limit) {
      const { rows } = await db.query<CampaignRecipientRow>(
        `select id::int, client_id::int, name, phone, segment, status, skip_reason, variables, error, queued_at, sent_at
           from crm.campaign_recipients
          where campaign_id = $1 and ($2::text is null or status = $2)
          order by id
          limit $3`,
        [id, status, limit],
      );
      return rows;
    },

    async approveCampaign(id, userId) {
      const { rowCount } = await db.query(
        `with done as (
           update crm.campaigns set status = 'approved', approved_by = $2::uuid, approved_at = now()
            where id = $1 and status = 'draft'
           returning id
         )
         ${AUDIT} select $2::uuid, 'crm', 'edit', 'crm_campaign', id::text, jsonb_build_object('action', 'approve') from done`,
        [id, userId],
      );
      return (rowCount ?? 0) > 0;
    },

    async launchCampaign(id, userId) {
      const { rows } = await db.query<{ launched: boolean; ids: number[] | null }>(
        `with campaign as (
           update crm.campaigns set status = 'sending', launched_by = $2::uuid, launched_at = now()
            where id = $1 and status = 'approved'
           returning id
         ),
         -- Opt-out que chegou depois da criação: sai na hora do envio.
         now_opted_out as (
           update crm.campaign_recipients r set status = 'skipped', skip_reason = 'opt_out', updated_at = now()
             from campaign, crm.client_consents cc
            where r.campaign_id = campaign.id and r.status = 'eligible'
              and cc.client_id = r.client_id and cc.whatsapp_marketing = 'opt_out'
           returning r.id
         ),
         queued as (
           update crm.campaign_recipients r set status = 'queued', queued_at = now(), updated_at = now()
             from campaign
            where r.campaign_id = campaign.id and r.status = 'eligible'
              and r.id not in (select id from now_opted_out)
           returning r.id
         ),
         logged as (
           ${AUDIT} select $2::uuid, 'crm', 'edit', 'crm_campaign', campaign.id::text,
                  jsonb_build_object('action', 'launch', 'queued', (select count(*) from queued))
             from campaign
         )
         select exists (select 1 from campaign) as launched, (select array_agg(id::int order by id) from queued) as ids`,
        [id, userId],
      );
      if (!rows[0]?.launched) return null;
      return rows[0].ids ?? [];
    },

    async cancelCampaign(id, userId) {
      const { rowCount } = await db.query(
        `with campaign as (
           update crm.campaigns set status = 'cancelled', cancelled_by = $2::uuid, cancelled_at = now()
            where id = $1 and status in ('draft', 'approved', 'sending')
           returning id
         ),
         stopped as (
           update crm.campaign_recipients r set status = 'cancelled', updated_at = now()
             from campaign where r.campaign_id = campaign.id and r.status in ('eligible', 'queued')
           returning r.id
         )
         ${AUDIT} select $2::uuid, 'crm', 'edit', 'crm_campaign', id::text,
                jsonb_build_object('action', 'cancel', 'stopped', (select count(*) from stopped))
           from campaign`,
        [id, userId],
      );
      return (rowCount ?? 0) > 0;
    },

    async recipientForSend(recipientId) {
      const { rows } = await db.query<RecipientForSend>(
        `select r.id::int, r.campaign_id::int, c.status as campaign_status, c.name as campaign_name, c.category,
                c.template_name, c.template_language, r.client_id::int, r.name, r.phone, r.segment, r.variables, r.status,
                coalesce(cc.whatsapp_marketing, 'unknown') as consent
           from crm.campaign_recipients r
           join crm.campaigns c on c.id = r.campaign_id
           left join crm.client_consents cc on cc.client_id = r.client_id
          where r.id = $1`,
        [recipientId],
      );
      return rows[0] ?? null;
    },

    async markRecipient(recipientId, status, { error = null, skipReason = null }) {
      await db.query(
        `update crm.campaign_recipients
            set status = $2, error = $3, skip_reason = coalesce($4, skip_reason),
                sent_at = case when $2 = 'sent' then now() else sent_at end, updated_at = now()
          where id = $1`,
        [recipientId, status, error, skipReason],
      );
    },

    async finishCampaignIfDone(campaignId) {
      await db.query(
        `update crm.campaigns set status = 'done', finished_at = now()
          where id = $1 and status = 'sending'
            and not exists (select 1 from crm.campaign_recipients where campaign_id = $1 and status = 'queued')`,
        [campaignId],
      );
    },

    async audit(userId, action, entity, entityId, details) {
      await db.query(`${AUDIT} values ($1::uuid, 'crm', $2, $3, $4, $5::jsonb)`, [userId, action, entity, entityId, JSON.stringify(details)]);
    },
  };
}
