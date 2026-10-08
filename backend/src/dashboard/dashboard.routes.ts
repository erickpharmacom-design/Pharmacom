import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { bearerToken, requireClientId } from '../http/guards.js';
import type { DashboardRepository } from './dashboard.repository.js';

export interface DashboardRoutesOptions {
  repo: DashboardRepository;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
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
};

const READ_RATE_LIMIT = { rateLimit: { max: 120, timeWindow: '1 minute' } };

const date = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const periodBody = (extra: Record<string, unknown> = {}) => ({
  body: {
    type: 'object',
    required: ['start_date', 'end_date'],
    properties: { start_date: date, end_date: date, ...extra },
  },
});

type Period = { start_date: string; end_date: string };

const isFresh = (request: FastifyRequest) => /no-cache/i.test(String(request.headers['cache-control'] ?? ''));

export const dashboardRoutes: FastifyPluginAsync<DashboardRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    const token = bearerToken(request.headers.authorization);
    if (!token || !(await sessions.validate(token))) {
      return reply.code(401).send({ success: false, message: 'Sessão expirada. Faça login novamente.' });
    }
  });

  const cached = <T>(request: FastifyRequest, key: string, ttlMs: number, load: () => Promise<T>) =>
    cache.get(key, ttlMs, load, { fresh: isFresh(request) });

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
};
