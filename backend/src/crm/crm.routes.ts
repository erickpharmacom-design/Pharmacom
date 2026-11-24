import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { enqueueCampaignRecipients } from './crm.jobs.js';
import type { CrmRepository } from './crm.repository.js';
import {
  buildSegmentSummary,
  buildTransitionMatrix,
  channelEligibility,
  CLIENT_SORTS,
  CONSENTS,
  CONTACT_WINDOW,
  countAudience,
  insideContactWindow,
  MOVEMENTS,
  OBJECTIVES,
  onlyDigits,
  resolveAudience,
  RULE_VERSION,
  SEGMENTS_OR_NONE,
  TEMPLATE_VARIABLES,
  todayInSaoPaulo,
  type ClientFilters,
  type ClientSort,
  type Objective,
  type TemplateVariable,
} from './segments.js';

export interface CrmRoutesOptions {
  repo: CrmRepository;
  clientId: string;
  sessions: SessionValidator;
  /** Disparo de campanhas: só com a fila e CAMPAIGN_DISPATCH_ENABLED + Hyperflow configurados. */
  dispatch: { enabled: boolean; enqueue: JobQueue['enqueue'] | null };
  now?: () => Date;
}

const bad = (reply: FastifyReply, message: string, code = 400) => reply.code(code).send({ success: false, message });

const money = { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1_000_000_000 }] };
const count = { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 0, maximum: 100_000 }] };
const optionalDate = { anyOf: [{ type: 'null' }, date] };
const list = (values: readonly string[]) => ({ type: 'array', maxItems: values.length, uniqueItems: true, items: { type: 'string', enum: [...values] } });
const id = { type: 'integer', minimum: 1 };

export const FILTERS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    reference_date: optionalDate,
    segments: list(SEGMENTS_OR_NONE),
    previous_segments: list(SEGMENTS_OR_NONE),
    movements: list(MOVEMENTS),
    consents: list(CONSENTS),
    search: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 80 }] },
    min_revenue: money,
    max_revenue: money,
    min_orders: count,
    max_orders: count,
    min_days_since: count,
    max_days_since: count,
    purchased_from: optionalDate,
    purchased_to: optionalDate,
    only_contactable: { type: 'boolean' },
  },
};

const SORT_PROPS = {
  sort: { type: 'string', enum: [...CLIENT_SORTS] },
  direction: { type: 'string', enum: ['asc', 'desc'] },
};

const AUDIENCE_PROPS = {
  filters: FILTERS_SCHEMA,
  require_opt_in: { type: 'boolean' },
  cooldown_days: { type: 'integer', minimum: 0, maximum: 90 },
  template_variables: { type: 'array', maxItems: 10, items: { type: 'string', enum: [...TEMPLATE_VARIABLES] } },
};

/** Ordem padrão de cada coluna: números e datas do maior para o menor, nome e posição em ordem crescente. */
const defaultDirection = (sort: ClientSort) => (sort === 'name' || sort === 'position' ? 'asc' : 'desc');

/** Lista e exportação: cada cliente com a elegibilidade de canal calculada. */
const withEligibility = <T extends { phone: string | null; consent: (typeof CONSENTS)[number] }>(rows: T[]) =>
  rows.map((row) => ({ ...row, channel: channelEligibility(onlyDigits(row.phone), row.consent) }));

export const EXPORT_LIMIT = 20_000;

// Segmentação Ouro/Prata/Bronze, lista de clientes, consentimento e campanhas (área "CRM").
export const crmRoutes: FastifyPluginAsync<CrmRoutesOptions> = async (app, { repo, clientId, sessions, dispatch, now = () => new Date() }) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  const today = () => todayInSaoPaulo(now());
  const dispatchReady = () => dispatch.enabled && dispatch.enqueue !== null;

  // ── Painel ──────────────────────────────────────────────────────────────────

  app.post<{ Body: { reference_date?: string | null; start_date?: string | null; end_date?: string | null } }>(
    '/crm/get_overview',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { reference_date: optionalDate, start_date: optionalDate, end_date: optionalDate } } },
    },
    async (request, reply) => {
      const startDate = request.body.start_date ?? '1900-01-01';
      const endDate = request.body.end_date ?? today();
      if (startDate > endDate) return bad(reply, 'Período inválido.');
      const [data, dates, runs] = await Promise.all([
        repo.summary({ referenceDate: request.body.reference_date ?? null, startDate, endDate }),
        repo.snapshotDates(),
        repo.listRuns(1),
      ]);
      const summary = buildSegmentSummary(data.rows, data.total_distinct_products);
      const diff = Math.abs(summary.totals.revenue - data.reconciliation.revenue);
      return {
        success: true,
        reference_date: data.reference_date,
        period: { start_date: request.body.start_date ?? null, end_date: endDate },
        rule: { version: RULE_VERSION, value_weight: 0.5, frequency_weight: 0.5 },
        snapshot_dates: dates,
        last_run: runs[0] ?? null,
        ...summary,
        reconciliation: {
          ...data.reconciliation,
          matches: diff < 0.01 && summary.totals.orders === data.reconciliation.orders,
        },
      };
    },
  );

  app.post<{ Body: { start_date: string; end_date: string; granularity?: 'day' | 'week' | 'month' } }>(
    '/crm/get_history',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['start_date', 'end_date'],
          properties: { start_date: date, end_date: date, granularity: { type: 'string', enum: ['day', 'week', 'month'] } },
        },
      },
    },
    async (request, reply) => {
      const { start_date: startDate, end_date: endDate, granularity = 'day' } = request.body;
      if (startDate > endDate) return bad(reply, 'Período inválido.');
      return { success: true, granularity, points: await repo.history({ startDate, endDate, granularity }) };
    },
  );

  app.post<{ Body: { from_date: string; to_date: string } }>(
    '/crm/get_transitions',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['from_date', 'to_date'], properties: { from_date: date, to_date: date } } },
    },
    async (request, reply) => {
      const { from_date: fromDate, to_date: toDate } = request.body;
      if (fromDate >= toDate) return bad(reply, 'A data inicial precisa ser anterior à final.');
      const dates = new Set(await repo.snapshotDates());
      if (!dates.has(fromDate) || !dates.has(toDate)) return bad(reply, 'Escolha datas que tenham classificação calculada.');
      return { success: true, from_date: fromDate, to_date: toDate, ...buildTransitionMatrix(await repo.transitions({ fromDate, toDate })) };
    },
  );

  app.post('/crm/list_runs', { config: READ_RATE_LIMIT }, async () => ({ success: true, runs: await repo.listRuns(60) }));

  // Reprocessar: mesma data substitui o snapshot daquela data (não duplica o histórico).
  app.post<{ Body: { reference_date?: string | null } }>(
    '/crm/recompute_segments',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', properties: { reference_date: optionalDate } } } },
    async (request, reply) => {
      const referenceDate = request.body.reference_date ?? today();
      if (referenceDate > today()) return bad(reply, 'Não dá para classificar uma data futura.');
      try {
        return { success: true, run: await repo.computeSegments(referenceDate, 'manual', request.sessionUserId) };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Lista de clientes ───────────────────────────────────────────────────────

  app.post<{ Body: { filters?: ClientFilters; sort?: ClientSort; direction?: 'asc' | 'desc'; page?: number; page_size?: number } }>(
    '/crm/list_clients',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            filters: FILTERS_SCHEMA,
            ...SORT_PROPS,
            page: { type: 'integer', minimum: 1, maximum: 10_000 },
            page_size: { type: 'integer', minimum: 10, maximum: 100 },
          },
        },
      },
    },
    async (request) => {
      const { filters = {}, sort = 'position', page = 1, page_size: pageSize = 50 } = request.body;
      const direction = request.body.direction ?? defaultDirection(sort);
      const result = await repo.listClients({ filters, sort, direction, limit: pageSize, offset: (page - 1) * pageSize });
      return { success: true, page, page_size: pageSize, total: result.total, reference_date: result.reference_date, clients: withEligibility(result.rows) };
    },
  );

  // Exportação: os mesmos filtros e a mesma ordem da tela, sem paginação; fica registrada (LGPD).
  app.post<{ Body: { filters?: ClientFilters; sort?: ClientSort; direction?: 'asc' | 'desc'; format?: 'xlsx' | 'csv' } }>(
    '/crm/export_clients',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { filters: FILTERS_SCHEMA, ...SORT_PROPS, format: { type: 'string', enum: ['xlsx', 'csv'] } } } },
    },
    async (request, reply) => {
      const { filters = {}, sort = 'position', format = 'xlsx' } = request.body;
      const direction = request.body.direction ?? defaultDirection(sort);
      const result = await repo.listClients({ filters, sort, direction, limit: EXPORT_LIMIT + 1, offset: 0 });
      if (result.rows.length > EXPORT_LIMIT) return bad(reply, `A lista passa de ${EXPORT_LIMIT} clientes. Use mais filtros.`);
      await repo.audit(request.sessionUserId, 'create', 'crm_export', format, { filters, sort, direction, rows: result.rows.length });
      return { success: true, reference_date: result.reference_date, total: result.rows.length, clients: withEligibility(result.rows) };
    },
  );

  app.post<{ Body: { client_id: number } }>(
    '/crm/get_client_timeline',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['client_id'], properties: { client_id: id } } } },
    async (request, reply) => {
      const timeline = await repo.clientTimeline(request.body.client_id);
      if (!timeline.client) return bad(reply, 'Cliente não encontrado.', 404);
      return { success: true, ...timeline };
    },
  );

  app.post<{ Body: { client_id: number; status: 'opt_in' | 'opt_out'; note?: string | null } }>(
    '/crm/save_client_consent',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['client_id', 'status'],
          properties: {
            client_id: id,
            status: { type: 'string', enum: ['opt_in', 'opt_out'] },
            note: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 300 }] },
          },
        },
      },
    },
    async (request, reply) => {
      const { client_id: clientIdValue, status, note } = request.body;
      const saved = await repo.saveConsent({ clientId: clientIdValue, status, source: 'manual', note: note?.trim() || null, userId: request.sessionUserId });
      if (!saved) return bad(reply, 'Cliente não encontrado.', 404);
      await repo.audit(request.sessionUserId, 'edit', 'crm_consent', String(clientIdValue), { status, note: note?.trim() || null });
      return { success: true };
    },
  );

  // ── Campanhas ───────────────────────────────────────────────────────────────

  app.post('/crm/get_settings', { config: READ_RATE_LIMIT }, async () => ({
    success: true,
    dispatch_enabled: dispatchReady(),
    inside_contact_window: insideContactWindow(now()),
    contact_window: CONTACT_WINDOW,
    objectives: Object.entries(OBJECTIVES).map(([key, value]) => ({ key, ...value })),
    template_variables: TEMPLATE_VARIABLES,
  }));

  type AudienceBody = { filters?: ClientFilters; require_opt_in?: boolean; cooldown_days?: number; template_variables?: TemplateVariable[] };

  const buildAudience = async (body: AudienceBody) => {
    const filters = body.filters ?? {};
    const requireOptIn = body.require_opt_in ?? true;
    const cooldownDays = body.cooldown_days ?? 7;
    const [{ reference_date: referenceDate, candidates }, recentlyMessaged] = await Promise.all([
      repo.audienceCandidates(filters),
      repo.recentlyMessaged(cooldownDays),
    ]);
    const recipients = resolveAudience(candidates, { requireOptIn, recentlyMessaged, variables: body.template_variables ?? [] });
    return { filters, requireOptIn, cooldownDays, referenceDate, recipients };
  };

  app.post<{ Body: AudienceBody }>(
    '/crm/preview_audience',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', properties: AUDIENCE_PROPS } } },
    async (request) => {
      const { referenceDate, recipients } = await buildAudience(request.body);
      return {
        success: true,
        reference_date: referenceDate,
        ...countAudience(recipients),
        sample: recipients.filter((recipient) => recipient.status === 'eligible').slice(0, 5),
      };
    },
  );

  app.post<{
    Body: AudienceBody & {
      name: string;
      objective: Objective;
      template_name: string;
      template_language?: string;
      notes?: string | null;
    };
  }>(
    '/crm/create_campaign',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['name', 'objective', 'template_name'],
          properties: {
            ...AUDIENCE_PROPS,
            name: { type: 'string', minLength: 1, maxLength: 80 },
            objective: { type: 'string', enum: Object.keys(OBJECTIVES) },
            template_name: { type: 'string', pattern: '^[a-z0-9_]{1,512}$' },
            template_language: { type: 'string', pattern: '^[a-z]{2}(_[A-Z]{2})?$' },
            notes: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 500 }] },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const { filters, requireOptIn, cooldownDays, referenceDate, recipients } = await buildAudience(body);
      if (!referenceDate) return bad(reply, 'Ainda não há classificação calculada. Calcule a segmentação antes de criar a campanha.');
      const counts = countAudience(recipients);
      if (counts.eligible === 0) return bad(reply, 'Nenhum cliente desse público pode receber a campanha. Revise os filtros e o consentimento.');
      try {
        const campaignId = await repo.createCampaign(
          {
            name: body.name.trim(),
            objective: body.objective,
            // A categoria sai do objetivo: publicidade nunca vai como Utilidade.
            category: OBJECTIVES[body.objective].category,
            template_name: body.template_name,
            template_language: body.template_language ?? 'pt_BR',
            template_variables: body.template_variables ?? [],
            // O público fica preso à data do snapshot usado na criação.
            filters: { ...filters, reference_date: referenceDate },
            reference_date: referenceDate,
            require_opt_in: requireOptIn,
            cooldown_days: cooldownDays,
            notes: body.notes?.trim() || null,
          },
          recipients,
          request.sessionUserId!,
        );
        return { success: true, campaign_id: campaignId, ...counts };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post('/crm/list_campaigns', { config: READ_RATE_LIMIT }, async () => ({ success: true, campaigns: await repo.listCampaigns() }));

  app.post<{ Body: { id: number; status?: string | null } }>(
    '/crm/get_campaign',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['id'],
          properties: { id, status: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['eligible', 'skipped', 'queued', 'sent', 'failed', 'cancelled'] }] } },
        },
      },
    },
    async (request, reply) => {
      const campaign = await repo.getCampaign(request.body.id);
      if (!campaign) return bad(reply, 'Campanha não encontrada.', 404);
      const recipients = await repo.campaignRecipients(request.body.id, request.body.status ?? null, 500);
      return { success: true, campaign, recipients, dispatch_enabled: dispatchReady() };
    },
  );

  app.post<{ Body: { id: number } }>(
    '/crm/approve_campaign',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      if (!(await repo.approveCampaign(request.body.id, request.sessionUserId!))) {
        return bad(reply, 'Só dá para aprovar campanha em rascunho.', 409);
      }
      return { success: true };
    },
  );

  // Exportar nunca dispara: só esta rota envia, com a campanha aprovada e o disparo ligado.
  app.post<{ Body: { id: number } }>(
    '/crm/launch_campaign',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      if (!dispatchReady()) {
        return bad(reply, 'O disparo de campanhas ainda está desligado. Falta configurar a Hyperflow (ver pendências de WhatsApp).', 409);
      }
      const ids = await repo.launchCampaign(request.body.id, request.sessionUserId!);
      if (ids === null) return bad(reply, 'Só dá para enviar campanha aprovada.', 409);
      await enqueueCampaignRecipients(dispatch.enqueue!, request.body.id, ids);
      if (ids.length === 0) await repo.finishCampaignIfDone(request.body.id);
      return { success: true, queued: ids.length, inside_contact_window: insideContactWindow(now()) };
    },
  );

  app.post<{ Body: { id: number } }>(
    '/crm/cancel_campaign',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      if (!(await repo.cancelCampaign(request.body.id, request.sessionUserId!))) {
        return bad(reply, 'Essa campanha já terminou ou foi cancelada.', 409);
      }
      return { success: true };
    },
  );
};

const sameSecret = (received: string, expected: string) => {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
};

export interface CrmWebhooksOptions {
  repo: Pick<CrmRepository, 'optOutByPhone'>;
  /** HYPERFLOW_INBOUND_SECRET; sem ele a rota responde 503. */
  secret: string | null;
}

// Chamada pela Hyperflow quando o cliente pede para sair (ex.: responde SAIR). Header x-hub-secret.
export const crmWebhooksRoutes: FastifyPluginAsync<CrmWebhooksOptions> = async (app, { repo, secret }) => {
  app.post<{ Body: { phone: string; message?: string | null } }>(
    '/hyperflow/opt_out',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['phone'],
          properties: { phone: { type: 'string', minLength: 10, maxLength: 30 }, message: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 200 }] } },
        },
      },
    },
    async (request, reply) => {
      if (!secret) return reply.code(503).send({ success: false, message: 'Integração desligada.' });
      const received = request.headers['x-hub-secret'];
      if (typeof received !== 'string' || !sameSecret(received, secret)) return reply.code(401).send({ success: false, message: 'Não autorizado.' });
      const phone = onlyDigits(request.body.phone);
      if (phone.length < 10) return reply.code(400).send({ success: false, message: 'Telefone inválido.' });
      const note = request.body.message?.trim() ? `WhatsApp: ${request.body.message.trim().slice(0, 120)}` : 'Pedido de descadastro pelo WhatsApp';
      const clients = await repo.optOutByPhone(phone, note);
      return { success: true, clients };
    },
  );
};
