import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { type BroadcastSender, InvalidBroadcastError } from '../broadcasts/broadcasts.js';
import type { Rpc } from '../db/rpc.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { ManualSaleError, type ManualSaleInput, registerManualSale } from '../sales/manual-sale.js';

export interface OperationsRoutesOptions {
  rpc: Rpc;
  queue: Pick<JobQueue, 'enqueue'>;
  clientId: string;
  sessions: SessionValidator;
  /** Catálogo da Meta usado no carrinho do WhatsApp (o fluxo da Hyperflow fixava este valor). */
  metaCatalogId: string;
  /** Disparo imediato na Hyperflow (/broadcasts/<reason>); null = não configurado. */
  broadcast: BroadcastSender | null;
}

const READ_RATE_LIMIT = { rateLimit: { max: 120, timeWindow: '1 minute' } };
const WRITE_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

const id = { anyOf: [{ type: 'string', pattern: '^\\d{1,18}$' }, { type: 'integer', minimum: 1 }] };
const nullableText = { type: ['string', 'null'], maxLength: 500 };

// Envio do carrinho no WhatsApp, venda manual com frete e etiquetas. Estoque, catálogo da Meta,
// clientes e venda sem frete ficam nos módulos inventory, catalog e contacts.
export const operationsRoutes: FastifyPluginAsync<OperationsRoutesOptions> = async (
  app,
  { rpc, queue, clientId, sessions, metaCatalogId, broadcast },
) => {
  // Envio do carrinho (lista de produtos do catálogo da Meta) direto ao cliente no WhatsApp.
  const sendCart = async (reply: FastifyReply, cart: Record<string, unknown> & { phone: string }) => {
    if (!broadcast) {
      return reply.code(503).send({ success: false, message: 'Disparo pelo WhatsApp não configurado.' });
    }
    try {
      await broadcast('enviar_carrinho', cart);
    } catch (error) {
      if (error instanceof InvalidBroadcastError) {
        return reply.code(400).send({ success: false, message: 'Telefone do cliente inválido.' });
      }
      reply.log.error({ err: error }, 'falha ao disparar enviar_carrinho');
      return reply.code(502).send({ success: false, message: 'Não foi possível enviar ao cliente agora. Tente novamente.' });
    }
    return { success: true };
  };

  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('onRequest', requireSession(sessions));

  // ── Carrinho no WhatsApp ───────────────────────────────────────────────────

  const cartSchema = {
    phone: { type: 'string', minLength: 10, maxLength: 30 },
    products: {
      type: 'array',
      minItems: 1,
      maxItems: 30,
      items: { type: 'object', required: ['id'], properties: { id, quantity: { type: 'number', exclusiveMinimum: 0 } } },
    },
    include_insurance: { type: 'boolean' },
    include_discount: { type: 'boolean' },
    discount_type: { type: ['string', 'null'], enum: ['percentage', 'fixed', null] },
    discount_value: { type: ['number', 'null'], minimum: 0 },
  };

  type CartBody = {
    phone: string;
    products: Array<{ id: string | number; quantity?: number }>;
    include_insurance?: boolean;
    include_discount?: boolean;
    discount_type?: string | null;
    discount_value?: number | null;
  };

  const cartPayload = (body: CartBody, userId: string | null) => ({
    phone: body.phone,
    catalog_id: metaCatalogId,
    products: body.products.map((product) => ({
      id: String(product.id),
      ...(product.quantity ? { quantity: product.quantity } : {}),
    })),
    include_insurance: body.include_insurance ?? false,
    include_discount: body.include_discount ?? false,
    ...(body.include_discount && body.discount_type && body.discount_value != null
      ? { discount_type: body.discount_type, discount_value: body.discount_value }
      : {}),
    user_id: userId,
  });

  // "Enviar produtos ao cliente": lista do catálogo no WhatsApp.
  app.post<{ Body: CartBody }>(
    '/catalog/send_client_product',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['phone', 'products'], properties: cartSchema } } },
    async (request, reply) => sendCart(reply, cartPayload(request.body, request.sessionUserId)),
  );

  // "Enviar catálogo" da venda manual: o mesmo disparo enviar_carrinho, com as quantidades escolhidas.
  app.post<{ Body: CartBody }>(
    '/catalog/send_manual_catalog',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['phone', 'products'], properties: cartSchema } } },
    async (request, reply) => sendCart(reply, cartPayload(request.body, request.sessionUserId)),
  );

  // Venda manual paga na hora, com ou sem entrega. Com entrega, a etiqueta e a mensagem
  // ao cliente saem pela fila (pagamento_aprovado / pagamento_aprovado_sem_rastreio).
  app.post<{ Body: ManualSaleInput }>(
    '/orders/vendamanual_frete',
    {
      config: WRITE_RATE_LIMIT,
      bodyLimit: 64 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['phone', 'products', 'idempotency_key', 'user_id'],
          properties: {
            phone: { type: 'string', minLength: 10, maxLength: 30 },
            client_name: nullableText,
            client_id: { anyOf: [{ type: 'null' }, id] },
            user_id: { type: 'string', minLength: 1, maxLength: 64 },
            seller_id: { anyOf: [{ type: 'null' }, id] },
            seller_name: nullableText,
            user_phone: nullableText,
            catalog_id: nullableText,
            include_delivery: { type: 'boolean' },
            address: {
              type: ['object', 'null'],
              properties: Object.fromEntries(
                ['zip_code', 'street', 'number', 'complement', 'neighborhood', 'city', 'state'].map((key) => [key, nullableText]),
              ),
            },
            products: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: { type: 'object', required: ['id', 'quantity'], properties: { id, quantity: { type: 'number', exclusiveMinimum: 0 } } },
            },
            include_insurance: { type: 'boolean' },
            insurance_value: { type: 'number', minimum: 0 },
            shipping_value: { type: 'number', minimum: 0 },
            include_discount: { type: 'boolean' },
            discount_type: { type: ['string', 'null'], enum: ['percentage', 'fixed', null] },
            discount_value: { type: ['number', 'null'], minimum: 0 },
            idempotency_key: { type: 'string', minLength: 8, maxLength: 200 },
          },
        },
      },
    },
    async (request, reply) => {
      let sale;
      try {
        // user_id é o do vendedor responsável escolhido na tela; o banco confere se ele está ativo.
        sale = await registerManualSale({ rpc, enqueue: queue.enqueue }, request.body);
      } catch (error) {
        if (error instanceof ManualSaleError) return reply.code(400).send({ success: false, message: error.message });
        return sendDbError(reply, error);
      }
      return {
        success: true,
        message: sale.labelScheduled ? 'Venda registrada. A etiqueta e o aviso ao cliente seguem em instantes.' : 'Venda registrada.',
        payload: [{ sale_order_id: sale.saleOrderId, payment_id: sale.paymentId, client_id: sale.clientId }],
      };
    },
  );
};
