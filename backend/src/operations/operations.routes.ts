import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { type BroadcastSender, InvalidBroadcastError } from '../broadcasts/broadcasts.js';
import { createRpc, type Rpc } from '../db/rpc.js';
import { saleTermsSchema, toSaleTerms, type SaleTermsBody, type SaleTermsService } from '../finance/sales.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { ManualSaleError, type ManualSaleInput, registerManualSale } from '../sales/manual-sale.js';
import { type Carrier, CARRIERS } from '../shipping/carrier.js';
import type { CarrierChoices } from '../shipping/carrier-choices.js';
import type { RetryLabel } from '../shipping/retry-label.js';
import type { ShippingRates } from '../shipping/shipping-rates.js';
import { BRAZIL_STATES, type StateCarrier, type StateCarriers } from '../shipping/state-carriers.js';

export interface OperationsRoutesOptions {
  rpc: Rpc;
  queue: Pick<JobQueue, 'enqueue'>;
  clientId: string;
  sessions: SessionValidator;
  /** Catálogo da Meta usado no carrinho do WhatsApp (o fluxo da Hyperflow fixava este valor). */
  metaCatalogId: string;
  /** Disparo imediato na Hyperflow (/broadcasts/<reason>); null = não configurado. */
  broadcast: BroadcastSender | null;
  /** Reprocessar etiqueta de pedido pago; sem ele a rota responde 503. */
  retryLabel?: RetryLabel;
  /** Guarda a transportadora escolhida no "Enviar catálogo" até o pagamento. */
  carrierChoices?: Pick<CarrierChoices, 'save'>;
  /** Transportadora por estado (tela Envios). */
  stateCarriers?: Pick<StateCarriers, 'list' | 'save'>;
  shippingRates?: ShippingRates;
  /** Forma de pagamento da venda manual (Pix, cartão, fiado). Sem ele, payment_terms é recusado. */
  saleTerms?: SaleTermsService;
}

const READ_RATE_LIMIT = { rateLimit: { max: 120, timeWindow: '1 minute' } };
const WRITE_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

const id = { anyOf: [{ type: 'string', pattern: '^\\d{1,18}$' }, { type: 'integer', minimum: 1 }] };
const nullableText = { type: ['string', 'null'], maxLength: 500 };

// Envio do carrinho no WhatsApp, venda manual com frete e etiquetas. Estoque, catálogo da Meta,
// clientes e venda sem frete ficam nos módulos inventory, catalog e contacts.
export const operationsRoutes: FastifyPluginAsync<OperationsRoutesOptions> = async (
  app,
  { rpc, queue, clientId, sessions, metaCatalogId, broadcast, retryLabel, carrierChoices, stateCarriers, shippingRates, saleTerms },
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
    carrier: { type: ['string', 'null'], enum: [...CARRIERS, null] },
  };

  type CartBody = {
    phone: string;
    products: Array<{ id: string | number; quantity?: number }>;
    include_insurance?: boolean;
    include_discount?: boolean;
    discount_type?: string | null;
    discount_value?: number | null;
    carrier?: Carrier | null;
  };

  // Com transportadora escolhida, ela fica guardada antes do disparo: se não der para
  // guardar, o carrinho não sai (melhor repetir do que a etiqueta ir pela transportadora errada).
  const sendCartWithCarrier = async (request: FastifyRequest<{ Body: CartBody }>, reply: FastifyReply) => {
    const { carrier } = request.body;
    if (carrier) {
      if (!carrierChoices) {
        return reply.code(503).send({ success: false, message: 'Escolha de transportadora indisponível no momento.' });
      }
      try {
        await carrierChoices.save(request.body.phone, carrier, request.sessionUserId ?? null);
      } catch (error) {
        return sendDbError(reply, error);
      }
    }
    return sendCart(reply, cartPayload(request.body, request.sessionUserId));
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
    async (request, reply) => sendCartWithCarrier(request, reply),
  );

  // "Enviar catálogo" da venda manual: o mesmo disparo enviar_carrinho, com as quantidades escolhidas.
  app.post<{ Body: CartBody }>(
    '/catalog/send_manual_catalog',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['phone', 'products'], properties: cartSchema } } },
    async (request, reply) => sendCartWithCarrier(request, reply),
  );

  // Venda manual paga na hora, com ou sem entrega. Com entrega, a etiqueta e a mensagem
  // ao cliente saem pela fila (pagamento_aprovado / pagamento_aprovado_sem_rastreio).
  app.post<{ Body: ManualSaleInput & { payment_terms?: SaleTermsBody } }>(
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
            carrier: { type: ['string', 'null'], enum: [...CARRIERS, null] },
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
            payment_terms: saleTermsSchema,
          },
        },
      },
    },
    async (request, reply) => {
      const terms = toSaleTerms(request.body.payment_terms);
      let sale;
      try {
        if (terms) {
          if (!saleTerms) return reply.code(503).send({ success: false, message: 'Forma de pagamento indisponível.' });
          const problem = await saleTerms.problem(terms, Boolean(request.body.include_delivery));
          if (problem) return reply.code(400).send({ success: false, message: problem });
          // Venda e forma de pagamento na mesma transação: se uma falhar, nada fica gravado.
          sale = await saleTerms.transaction((db) =>
            registerManualSale({ rpc: createRpc(db), enqueue: queue.enqueue }, request.body, async ({ saleOrderId, paymentId }) => {
              if (!paymentId) throw new Error(`Venda ${saleOrderId} sem pagamento`);
              await saleTerms.apply(db, { saleOrderId, paymentId, terms, userId: request.sessionUserId! });
            }),
          );
        } else {
          // user_id é o do vendedor responsável escolhido na tela; o banco confere se ele está ativo.
          sale = await registerManualSale({ rpc, enqueue: queue.enqueue }, request.body);
        }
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
  // ── Etiqueta ───────────────────────────────────────────────────────────────

  // Reprocessa a etiqueta de um pedido pago que falhou (ex.: sem saldo no Melhor Envio).
  app.post<{ Body: { sale_order_id: number | string } }>(
    '/orders/retry_label',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['sale_order_id'], properties: { sale_order_id: id } } },
    },
    async (request, reply) => {
      if (!retryLabel) {
        return reply.code(503).send({ success: false, message: 'Reprocessamento de etiquetas não configurado.' });
      }
      let result;
      try {
        result = await retryLabel(String(request.body.sale_order_id));
      } catch (error) {
        return sendDbError(reply, error);
      }
      switch (result.status) {
        case 'not_paid':
          return reply.code(409).send({ success: false, message: 'Só dá para reenviar a etiqueta de um pedido pago.' });
        case 'already_done':
          return reply.code(409).send({ success: false, message: 'A etiqueta deste pedido já foi gerada.' });
        case 'in_progress':
          return { success: true, status: result.status, message: 'A etiqueta deste pedido já está sendo processada.' };
        case 'queued':
          return { success: true, status: result.status, message: 'Etiqueta enviada para processamento no Melhor Envio.' };
        case 'requeued':
          return {
            success: true,
            status: result.status,
            message: 'Etiqueta reenviada ao Melhor Envio.',
            last_error: result.lastError,
          };
      }
    },
  );

  // ── Envios: transportadora por estado ─────────────────────────────────────

  const stateCarriersUnavailable = (reply: FastifyReply) =>
    reply.code(503).send({ success: false, message: 'Configuração de envios indisponível.' });

  app.post('/shipping/get_state_carriers', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    if (!stateCarriers) return stateCarriersUnavailable(reply);
    try {
      return { success: true, items: await stateCarriers.list() };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { items: StateCarrier[] } }>(
    '/shipping/save_state_carriers',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['items'],
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: BRAZIL_STATES.length,
              items: {
                type: 'object',
                required: ['state', 'carrier'],
                properties: { state: { type: 'string', enum: [...BRAZIL_STATES] }, carrier: { type: 'string', enum: [...CARRIERS] } },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      if (!stateCarriers) return stateCarriersUnavailable(reply);
      try {
        await stateCarriers.save(request.body.items, request.sessionUserId ?? null);
        return { success: true, items: await stateCarriers.list() };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Envios: valor do frete por estado e cidade ────────────────────────────
  // O valor de cada cidade fica em orders.shipping_rates, lido também pelo checkout do WhatsApp.

  const ratesUnavailable = (reply: FastifyReply) =>
    reply.code(503).send({ success: false, message: 'Tabela de frete indisponível.' });
  const uf = { type: 'string', enum: [...BRAZIL_STATES] };
  const shippingValue = { type: 'number', minimum: 0, maximum: 10000, multipleOf: 0.01 };
  const city = { type: 'string', minLength: 1, maxLength: 120 };

  app.post('/shipping/get_shipping_rates', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    if (!shippingRates) return ratesUnavailable(reply);
    try {
      return { success: true, states: await shippingRates.listStates() };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { uf: string } }>(
    '/shipping/get_city_rates',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['uf'], properties: { uf } } } },
    async (request, reply) => {
      if (!shippingRates) return ratesUnavailable(reply);
      try {
        return { success: true, cities: await shippingRates.listCities(request.body.uf) };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { uf: string; shipping_value: number } }>(
    '/shipping/save_state_rate',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['uf', 'shipping_value'], properties: { uf, shipping_value: shippingValue } } },
    },
    async (request, reply) => {
      if (!shippingRates) return ratesUnavailable(reply);
      try {
        const { updatedCities } = await shippingRates.saveState(request.body.uf, request.body.shipping_value, request.sessionUserId ?? null);
        return { success: true, updated_cities: updatedCities };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // shipping_value null: a cidade volta a seguir o valor do estado.
  app.post<{ Body: { uf: string; city: string; shipping_value: number | null } }>(
    '/shipping/save_city_rate',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['uf', 'city', 'shipping_value'],
          // type com 'null' (e não anyOf): com anyOf, a coerção de tipos transformava null em 0.
          properties: { uf, city, shipping_value: { ...shippingValue, type: ['number', 'null'] } },
        },
      },
    },
    async (request, reply) => {
      if (!shippingRates) return ratesUnavailable(reply);
      try {
        const found = await shippingRates.saveCity(request.body.uf, request.body.city, request.body.shipping_value);
        if (!found) return reply.code(404).send({ success: false, message: 'Cidade não encontrada na tabela de frete.' });
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // Frete sugerido na venda manual: o da cidade de entrega ou o do estado.
  app.post<{ Body: { uf: string; city?: string } }>(
    '/shipping/get_rate',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['uf'], properties: { uf, city: { type: 'string', maxLength: 120 } } } },
    },
    async (request, reply) => {
      if (!shippingRates) return ratesUnavailable(reply);
      try {
        const rate = await shippingRates.rateFor(request.body.uf, request.body.city ?? '');
        return { success: true, shipping_value: rate?.shippingValue ?? null, source: rate?.source ?? null };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
