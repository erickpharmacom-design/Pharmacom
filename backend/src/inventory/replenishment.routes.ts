import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { todayInSaoPaulo } from '../finance/sales.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { ReplenishmentRepository } from './replenishment.repository.js';
import { replenishmentFor, type StockParams } from './replenishment.js';

export interface ReplenishmentRoutesOptions {
  repo: ReplenishmentRepository;
  clientId: string;
  sessions: SessionValidator;
  now?: () => Date;
}

const id = { type: 'integer', minimum: 1 };
const nullableQty = { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1_000_000 }] };
const nullablePositive = { anyOf: [{ type: 'null' }, { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000 }] };

export const replenishmentRoutes: FastifyPluginAsync<ReplenishmentRoutesOptions> = async (
  app,
  { repo, clientId, sessions, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  // RN-106 a RN-108: em trânsito, compra sugerida e valor do estoque pelas camadas.
  app.post('/inventory/get_replenishment', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      const today = todayInSaoPaulo(now());
      const [raw, checks] = await Promise.all([repo.rows(today), repo.flagged()]);
      const products = raw.map(replenishmentFor);
      return {
        success: true,
        today,
        products,
        stock_value: Math.round(products.reduce((sum, row) => sum + row.stock_value, 0) * 100) / 100,
        to_buy: products.filter((row) => row.suggested > 0).length,
        ...checks,
      };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: StockParams & { product_id: number } }>(
    '/inventory/save_stock_params',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['product_id'],
          properties: {
            product_id: id,
            safety_stock: nullableQty,
            coverage_days: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 1, maximum: 365 }] },
            min_order: nullablePositive,
            order_multiple: nullablePositive,
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      try {
        const saved = await repo.saveParams(
          body.product_id,
          {
            safety_stock: body.safety_stock ?? null,
            coverage_days: body.coverage_days ?? null,
            min_order: body.min_order ?? null,
            order_multiple: body.order_multiple ?? null,
          },
          request.sessionUserId!,
        );
        if (!saved) return reply.code(404).send({ success: false, message: 'Produto não encontrado.' });
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { product_id: number } }>(
    '/inventory/get_cost_layers',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['product_id'], properties: { product_id: id } } } },
    async (request, reply) => {
      try {
        return { success: true, layers: await repo.layers(request.body.product_id) };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
