import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import type { InventoryRepository } from './inventory.repository.js';

export interface InventoryRoutesOptions {
  repo: InventoryRepository;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
}

const READ_RATE_LIMIT = { rateLimit: { max: 120, timeWindow: '1 minute' } };
const WRITE_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

// Ordem importa (coerceTypes usa a primeira opção que aceitar): null/'' antes de número.
const date = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const digits = { type: 'string', pattern: '^\\d{1,18}$' };
const id = { anyOf: [digits, { type: 'integer', minimum: 1 }] };
const optionalId = { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 0 }, digits, { type: 'integer', minimum: 1 }] };

const toId = (value: unknown) => (value == null || value === '' ? null : String(value));

interface CreateMovementBody {
  product_id: number | string;
  movement_type_id: number;
  quantity: number;
  unit_cost?: number | null;
  reference_type?: string | null;
  reference_id?: number | string | null;
  notes?: string | null;
  moved_at?: string | null;
}

// Sem cache aqui: vendas (Hyperflow) e pagamentos de parceiro também movimentam o estoque.
export const inventoryRoutes: FastifyPluginAsync<InventoryRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('onRequest', requireSession(sessions));

  app.post<{ Body: { start_date: string; end_date: string } }>(
    '/inventory/get_stock_movements',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['start_date', 'end_date'],
          properties: { start_date: date, end_date: date },
        },
      },
    },
    async (request) => repo.getMovements(request.body.start_date, request.body.end_date),
  );

  app.post<{ Body: CreateMovementBody }>(
    '/inventory/create_stock_movement',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['product_id', 'movement_type_id', 'quantity'],
          properties: {
            product_id: id,
            movement_type_id: { type: 'integer', minimum: 1 },
            quantity: { type: 'number', not: { const: 0 } },
            unit_cost: { type: ['number', 'null'], minimum: 0 },
            reference_type: { type: ['string', 'null'], maxLength: 100 },
            reference_id: optionalId,
            notes: { type: ['string', 'null'], maxLength: 2000 },
            moved_at: { type: ['string', 'null'], maxLength: 40 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      let row: unknown;
      try {
        row = await repo.createMovement({
          productId: String(body.product_id),
          movementTypeId: body.movement_type_id,
          quantity: body.quantity,
          unitCost: body.unit_cost ?? null,
          referenceType: body.reference_type?.trim() || null,
          referenceId: toId(body.reference_id),
          notes: body.notes?.trim() || null,
          movedAt: body.moved_at || null,
          // Responsável vem da sessão, nunca do corpo.
          userId: request.sessionUserId as string,
        });
      } catch (error) {
        return sendDbError(reply, error, { foreignKey: 'Produto ou tipo de movimentação não encontrado.' });
      }
      // A listagem de produtos mostra o estoque.
      cache.invalidate('products:');
      return { success: true, message: 'Movimentação de estoque realizada com sucesso.', payload: [row] };
    },
  );
};
