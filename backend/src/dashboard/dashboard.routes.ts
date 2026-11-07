import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, digits, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import { type MelhorEnvioClient, MelhorEnvioError } from '../melhor-envio/melhor-envio.client.js';
import type { DashboardRepository } from './dashboard.repository.js';
import { ABC_DAYS, buildAbcCurve, buildCustomerSegments, buildPartnerResults } from './analytics.js';
import { addMonths, buildGoalSuggestions, type MonthlyGoalsOverview } from './monthly-goals.js';

export interface DashboardRoutesOptions {
  repo: DashboardRepository;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
  /** null = integração com o Melhor Envio não configurada. */
  melhorEnvio: MelhorEnvioClient | null;
  /** Relógio da tela de metas (testes fixam o mês atual). */
  now?: () => Date;
}

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

// Quanto cada dado pode ficar guardado antes de consultar o banco de novo.
const TTL = {
  scoreboard: MINUTE,
  sellersReport: MINUTE,
  crmIndicators: 5 * MINUTE,
  athletesPerformance: 5 * MINUTE,
  sales: 15 * SECOND,
  ordersWithSellers: 15 * SECOND,
  melhorEnvioBalance: MINUTE,
};

const periodBody = (extra: Record<string, unknown> = {}) => ({
  body: {
    type: 'object',
    required: ['start_date', 'end_date'],
    properties: { start_date: date, end_date: date, ...extra },
  },
});

type Period = { start_date: string; end_date: string };

const month = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' };

// Quantas alterações de meta a tela mostra (as mais recentes).
const GOAL_CHANGES_LIMIT = 200;

/** "2026-11": mês de agora no horário de Brasília. */
const currentMonth = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(date);

/** "2026-11-07": hoje no horário de Brasília. */
const today = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

const addDays = (day: string, delta: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
};

const isFresh = (request: FastifyRequest) => /no-cache/i.test(String(request.headers['cache-control'] ?? ''));

export const dashboardRoutes: FastifyPluginAsync<DashboardRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache, melhorEnvio, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  // preValidation (e não onRequest): o rate-limit roda antes, então token inválido também é contado.
  app.addHook('preValidation', requireSession(sessions));

  const cached = <T>(request: FastifyRequest, key: string, ttlMs: number, load: () => Promise<T>) =>
    cache.get(key, ttlMs, load, { fresh: isFresh(request) });

  // Sem cache: a tela de metas precisa ver na hora a alteração que acabou de fazer.
  const monthlyGoalsOverview = async (goalMonth = currentMonth(now())): Promise<MonthlyGoalsOverview> => {
    const thisMonth = currentMonth(now());
    const [goals, changes, revenue] = await Promise.all([
      repo.monthlyGoals(),
      repo.goalChanges(GOAL_CHANGES_LIMIT),
      repo.revenueByMonth(addMonths(goalMonth < thisMonth ? goalMonth : thisMonth, -13)),
    ]);
    return { goals, changes, suggestions: buildGoalSuggestions(goalMonth, thisMonth, revenue) };
  };

  app.post<{ Body: { reference_date: string } }>(
    '/orders/get_scoreboard',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['reference_date'], properties: { reference_date: date } } },
    },
    async (request) => {
      const { reference_date } = request.body;
      return cached(request, `scoreboard:${reference_date}`, TTL.scoreboard, () => repo.scoreboard(reference_date));
    },
  );

  app.post<{ Body: { start_date?: string; end_date?: string } | undefined }>(
    '/dashboard/get_crm_indicators',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { start_date: date, end_date: date } } },
    },
    async (request) => {
      const startDate = request.body?.start_date ?? null;
      const endDate = request.body?.end_date ?? null;
      return cached(request, `crm:${startDate}:${endDate}`, TTL.crmIndicators, () =>
        repo.crmIndicators({ startDate, endDate }),
      );
    },
  );

  app.post<{ Body: Period & { limit?: number } }>(
    '/dashboard/get_top_products_stock',
    { config: READ_RATE_LIMIT, schema: periodBody({ limit: { type: 'integer', minimum: 1, maximum: 50 } }) },
    async (request) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      const limit = request.body.limit ?? 15;
      return cached(request, `top-products:${startDate}:${endDate}:${limit}`, TTL.crmIndicators, () =>
        repo.topProductsStock({ startDate, endDate, limit }),
      );
    },
  );

  // ── DRE: receita líquida e resultado operacional ──────────────────────────

  app.post<{ Body: Period }>(
    '/dashboard/get_income_statement',
    { config: READ_RATE_LIMIT, schema: periodBody() },
    async (request) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      return cached(request, `income-statement:${startDate}:${endDate}`, TTL.crmIndicators, () =>
        repo.incomeStatement({ startDate, endDate }),
      );
    },
  );

  app.post('/dashboard/get_tax_rates', { config: READ_RATE_LIMIT }, async () => ({ items: await repo.taxRates() }));

  app.post<{ Body: { month: string; rate_pct: number } }>(
    '/dashboard/save_tax_rate',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['month', 'rate_pct'],
          properties: {
            month,
            rate_pct: { type: 'number', minimum: 0, maximum: 100 },
          },
        },
      },
    },
    async (request) => {
      const { month, rate_pct } = request.body;
      await repo.saveTaxRate({ month, rate_pct: Math.round(rate_pct * 100) / 100 }, request.sessionUserId ?? null);
      // A DRE de qualquer período pode usar esta alíquota (direto ou como estimativa dos meses seguintes).
      cache.invalidate('income-statement:');
      return { success: true, items: await repo.taxRates() };
    },
  );

  // ── Meta do mês: valor, sugestões e histórico de alterações ───────────────

  app.post<{ Body: { month?: string } | undefined }>(
    '/dashboard/get_monthly_goals',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', properties: { month } } } },
    async (request) => monthlyGoalsOverview(request.body?.month),
  );

  app.post<{ Body: { month: string; revenue_goal: number | null } }>(
    '/dashboard/save_monthly_goal',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['month', 'revenue_goal'],
          properties: {
            month,
            revenue_goal: { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1_000_000_000 }] },
          },
        },
      },
    },
    async (request) => {
      const { month: goalMonth, revenue_goal } = request.body;
      const value = revenue_goal === null ? null : Math.round(revenue_goal * 100) / 100;
      await repo.saveMonthlyGoal(goalMonth, value, request.sessionUserId ?? null);
      // O placar e a visão executiva mostram a meta do mês.
      cache.invalidate('scoreboard:');
      return { success: true, ...(await monthlyGoalsOverview(goalMonth)) };
    },
  );

  // ── Análises: resultado por parceiro, clientes (RFM) e curva ABC ─────────

  app.post<{ Body: Period }>(
    '/dashboard/get_partner_results',
    { config: READ_RATE_LIMIT, schema: periodBody() },
    async (request) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      return cached(request, `partner-results:${startDate}:${endDate}`, TTL.crmIndicators, async () =>
        buildPartnerResults(await repo.partnerResultRows({ startDate, endDate })),
      );
    },
  );

  app.post('/dashboard/get_customer_segments', { config: READ_RATE_LIMIT }, async (request) =>
    cached(request, `customer-segments:${today(now())}`, TTL.crmIndicators, async () =>
      buildCustomerSegments(await repo.customerRows()),
    ),
  );

  // Sempre os últimos 90 dias até hoje, independente do período da tela.
  app.post('/dashboard/get_abc_curve', { config: READ_RATE_LIMIT }, async (request) => {
    const endDate = today(now());
    const startDate = addDays(endDate, -(ABC_DAYS - 1));
    return cached(request, `abc-curve:${endDate}`, TTL.crmIndicators, async () =>
      buildAbcCurve(await repo.abcProductRows({ startDate, endDate }), startDate, endDate),
    );
  });

  app.post<{ Body: Period & { search?: string } }>(
    '/orders/get_sales',
    { config: READ_RATE_LIMIT, schema: periodBody({ search: { type: 'string', maxLength: 200 } }) },
    async (request) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      const search = request.body.search?.trim() || null;
      return cached(request, `sales:${startDate}:${endDate}:${search ?? ''}`, TTL.sales, () =>
        repo.sales({ startDate, endDate, search }),
      );
    },
  );

  app.post<{ Body: Period }>(
    '/orders/get_orders_with_sellers',
    { config: READ_RATE_LIMIT, schema: periodBody() },
    async (request) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      return cached(request, `orders-sellers:${startDate}:${endDate}`, TTL.ordersWithSellers, () =>
        repo.ordersWithSellers({ startDate, endDate }),
      );
    },
  );

  app.post<{ Body: Period }>(
    '/reports/vendedores',
    { config: READ_RATE_LIMIT, schema: periodBody() },
    async (request) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      return cached(request, `sellers:${startDate}:${endDate}`, TTL.sellersReport, () =>
        repo.sellersReport({ startDate, endDate }),
      );
    },
  );

  app.post('/contacts/get_athletes_performance', { config: READ_RATE_LIMIT }, async (request) =>
    cached(request, 'athletes-performance', TTL.athletesPerformance, () => repo.athletesPerformance()),
  );

  // ── Ações da tela (sob demanda, sem cache) ──────────────────────────────────

  app.post<{ Body: { p_athlete_id?: string } | undefined }>(
    '/contacts/get_athlete_acquisition_sales',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { p_athlete_id: digits } } },
    },
    async (request) => repo.athleteAcquisitionSales(request.body?.p_athlete_id ?? null),
  );

  app.post<{ Body: { p_client_phone: string } }>(
    '/contacts/get_client_sale_orders',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['p_client_phone'],
          properties: { p_client_phone: { type: 'string', minLength: 1, maxLength: 40 } },
        },
      },
    },
    async (request) => repo.clientSaleOrders(request.body.p_client_phone),
  );

  app.post<{ Body: { p_sale_order_id: string } }>(
    '/contacts/get_sale_partner_link_context',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['p_sale_order_id'], properties: { p_sale_order_id: digits } } },
    },
    async (request) => repo.salePartnerLinkContext(request.body.p_sale_order_id),
  );

  app.post<{
    Body: {
      p_sale_order_id: string;
      p_partner_id: string;
      p_notes?: string;
      p_override?: boolean;
      p_override_reason?: string;
    };
  }>(
    '/contacts/link_sale_to_partner_manual',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['p_sale_order_id', 'p_partner_id'],
          properties: {
            p_sale_order_id: digits,
            p_partner_id: digits,
            p_notes: { type: 'string', maxLength: 500 },
            p_override: { type: 'boolean' },
            p_override_reason: { type: 'string', maxLength: 500 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      let result: unknown;
      try {
        result = await repo.linkSaleToPartnerManual({
          saleOrderId: body.p_sale_order_id,
          partnerId: body.p_partner_id,
          notes: body.p_notes ?? null,
          override: body.p_override ?? false,
          overrideReason: body.p_override_reason ?? null,
        });
      } catch (error) {
        return sendDbError(reply, error);
      }
      // A função devolve success:false (sem lançar) quando recusa o vínculo.
      if ((result as { success?: unknown } | null)?.success !== false) {
        cache.invalidate('athletes-performance');
        cache.invalidate('partner-results:');
        // As listas de pedidos mostram o parceiro vinculado.
        cache.invalidate('sales:');
        cache.invalidate('orders-sellers:');
      }
      return result;
    },
  );

  // Saldo da conta do Melhor Envio (paga os fretes): card do Início.
  app.post(
    '/melhor_envio/get_balance',
    { config: READ_RATE_LIMIT },
    async (request, reply) => {
      if (!melhorEnvio) {
        return reply.code(503).send({ success: false, message: 'Integração com o Melhor Envio não configurada.' });
      }
      try {
        const balance = await cached(request, 'melhor-envio:balance', TTL.melhorEnvioBalance, () => melhorEnvio.balance());
        return { success: true, ...balance };
      } catch (error) {
        request.log.error({ err: error }, 'falha ao consultar saldo no Melhor Envio');
        const status = error instanceof MelhorEnvioError ? error.status : 0;
        const message =
          status === 401 || status === 403
            ? 'O token do Melhor Envio não tem permissão para consultar o saldo.'
            : 'Não foi possível consultar o saldo no Melhor Envio.';
        return reply.code(502).send({ success: false, message });
      }
    },
  );

  // Mesmo fluxo da Hyperflow: id do envio no banco → PDF da etiqueta (frente) e DACE (verso).
  app.post<{ Body: { sale_order_id: number } }>(
    '/orders/get_label',
    {
      // Cada etiqueta faz 2 chamadas ao Melhor Envio: limite igual ao das gravações.
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['sale_order_id'],
          properties: { sale_order_id: { type: 'integer', minimum: 1 } },
        },
      },
    },
    async (request, reply) => {
      if (!melhorEnvio) {
        return reply.code(503).send({ success: false, message: 'Integração com o Melhor Envio não configurada.' });
      }

      const orderId = await repo.melhorEnvioOrderId(request.body.sale_order_id);
      if (!orderId) {
        return reply.code(404).send({ success: false, message: 'Este pedido ainda não tem etiqueta no Melhor Envio.' });
      }

      const [label, dace] = await Promise.allSettled([melhorEnvio.labelUrl(orderId), melhorEnvio.daceUrl(orderId)]);
      if (label.status === 'rejected') {
        request.log.error({ err: label.reason }, 'falha ao buscar etiqueta no Melhor Envio');
        return reply.code(502).send({ success: false, message: 'Não foi possível buscar a etiqueta no Melhor Envio.' });
      }
      if (!label.value) {
        return reply.code(409).send({
          success: false,
          message: 'Etiqueta indisponível no Melhor Envio no momento. Tente novamente em instantes.',
        });
      }
      // A DACE é complementar: sem ela o front mostra só a etiqueta.
      if (dace.status === 'rejected') {
        request.log.warn({ err: dace.reason }, 'falha ao buscar DACE no Melhor Envio');
      }
      const verso = dace.status === 'fulfilled' ? dace.value : null;
      return verso ? { frente: label.value, verso } : { frente: label.value };
    },
  );

  app.post<{ Body: { sale_order_id: number } }>(
    '/orders/toggle_label_printed',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['sale_order_id'],
          properties: { sale_order_id: { type: 'integer', minimum: 1 } },
        },
      },
    },
    async (request, reply) => {
      const { found, labelPrintedAt } = await repo.toggleLabelPrinted(request.body.sale_order_id);
      if (!found) {
        return reply.code(404).send({ success: false, message: 'Rastreio não encontrado para este pedido.' });
      }
      // Pedidos ficam em cache compartilhado; sem isso a tela traria o estado antigo.
      cache.invalidate('sales:');
      cache.invalidate('orders-sellers:');
      return { label_printed_at: labelPrintedAt };
    },
  );
};
