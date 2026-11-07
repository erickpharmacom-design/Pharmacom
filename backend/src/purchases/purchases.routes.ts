import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { todayInSaoPaulo } from '../finance/sales.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { ExchangeRateClient } from './exchange-rate.client.js';
import type { PurchasesRepository } from './purchases.repository.js';
import { expectedDelivery, pricePurchase, purchaseProblem, type PurchaseInput } from './purchases.js';

export interface PurchasesRoutesOptions {
  repo: PurchasesRepository;
  exchangeRates: ExchangeRateClient;
  clientId: string;
  sessions: SessionValidator;
  cache?: TtlCache;
  now?: () => Date;
}

const id = { type: 'integer', minimum: 1 };
const nullableId = { anyOf: [{ type: 'null' }, id] };
const positive = { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000_000 };
const nonNegative = { type: 'number', minimum: 0, maximum: 1_000_000_000 };
const nullableDate = { anyOf: [{ type: 'null' }, date] };
const nullableText = (max: number) => ({ anyOf: [{ type: 'null' }, { type: 'string', maxLength: max }] });

const purchaseBody = {
  type: 'object',
  required: ['supplier_id', 'order_date', 'currency', 'items'],
  properties: {
    id,
    supplier_id: id,
    order_date: date,
    currency: { type: 'string', enum: ['BRL', 'USD'] },
    exchange_rate: { anyOf: [{ type: 'null' }, { type: 'number', exclusiveMinimum: 0, maximum: 100 }] },
    exchange_rate_source: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['ptax', 'manual'] }] },
    freight_supplier_id: nullableId,
    freight_mode: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['percent', 'fixed'] }] },
    freight_value: { anyOf: [{ type: 'null' }, nonNegative] },
    expected_delivery: nullableDate,
    notes: nullableText(1000),
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 200,
      items: {
        type: 'object',
        required: ['product_id', 'quantity', 'unit_price'],
        properties: { product_id: id, quantity: positive, unit_price: nonNegative },
      },
    },
  },
};

const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ success: false, message });
const notFound = (reply: FastifyReply) => reply.code(404).send({ success: false, message: 'Compra não encontrada.' });
const br = (iso: string) => iso.split('-').reverse().join('/');

/** Telas que leem estoque e custo pelo cache. */
const STOCK_CACHES = ['top-products:', 'income-statement:'];

export const purchasesRoutes: FastifyPluginAsync<PurchasesRoutesOptions> = async (
  app,
  { repo, exchangeRates, clientId, sessions, cache, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  const today = () => todayInSaoPaulo(now());
  const stockChanged = () => {
    for (const prefix of STOCK_CACHES) cache?.invalidate(prefix);
  };

  /** Normaliza, valida e calcula os itens; devolve a mensagem de erro quando não dá para salvar. */
  const prepare = async (body: PurchaseInput) => {
    const input: PurchaseInput = {
      ...body,
      exchange_rate: body.currency === 'USD' ? body.exchange_rate ?? null : null,
      exchange_rate_source: body.currency === 'USD' ? body.exchange_rate_source ?? 'manual' : null,
      freight_supplier_id: body.freight_supplier_id ?? null,
      freight_mode: body.freight_supplier_id ? body.freight_mode ?? null : null,
      freight_value: body.freight_supplier_id ? body.freight_value ?? null : null,
      expected_delivery: body.expected_delivery ?? null,
      notes: body.notes?.trim() || null,
    };
    const problem = purchaseProblem(input);
    if (problem) return { problem };
    const suppliers = await repo.suppliers();
    const supplier = suppliers.find((item) => item.id === input.supplier_id);
    if (!supplier) return { problem: 'Fornecedor não encontrado.' };
    if (input.freight_supplier_id && !suppliers.some((item) => item.id === input.freight_supplier_id)) return { problem: 'Freteiro não encontrado.' };
    if (!input.expected_delivery) input.expected_delivery = expectedDelivery(input.order_date, supplier.lead_time_days);
    return { input, priced: pricePurchase(input) };
  };

  app.post('/purchases/list_purchases', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      const [purchases, suppliers, accounts] = await Promise.all([repo.list(), repo.suppliers(), repo.accounts()]);
      return { success: true, today: today(), purchases, suppliers, accounts };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { id: number } }>(
    '/purchases/get_purchase',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const detail = await repo.get(request.body.id);
        if (!detail) return notFound(reply);
        return { success: true, ...detail, totals: pricePurchase({ ...detail.purchase, items: detail.items }).totals };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-52: PTAX de venda do dia (ou do último dia útil); a tela permite ajustar.
  app.post<{ Body: { date: string } }>(
    '/purchases/get_exchange_rate',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['date'], properties: { date } } } },
    async (request, reply) => {
      try {
        const quote = await exchangeRates.usdBrl(request.body.date > today() ? today() : request.body.date);
        if (!quote) return reply.code(404).send({ success: false, message: 'Cotação não encontrada para a data. Informe à mão.' });
        return { success: true, ...quote };
      } catch {
        return reply.code(502).send({ success: false, message: 'Não foi possível buscar a cotação no Banco Central. Informe à mão.' });
      }
    },
  );

  app.post<{ Body: PurchaseInput }>(
    '/purchases/create_purchase',
    { config: WRITE_RATE_LIMIT, bodyLimit: 64 * 1024, schema: { body: purchaseBody } },
    async (request, reply) => {
      try {
        const prepared = await prepare(request.body);
        if ('problem' in prepared) return bad(reply, prepared.problem!);
        const purchaseId = await repo.create(prepared.input, prepared.priced.items, request.sessionUserId!);
        return { success: true, id: purchaseId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: PurchaseInput & { id: number } }>(
    '/purchases/update_purchase',
    { config: WRITE_RATE_LIMIT, bodyLimit: 64 * 1024, schema: { body: { ...purchaseBody, required: ['id', ...purchaseBody.required] } } },
    async (request, reply) => {
      try {
        const prepared = await prepare(request.body);
        if ('problem' in prepared) return bad(reply, prepared.problem!);
        const result = await repo.update(request.body.id, prepared.input, prepared.priced.items, request.sessionUserId!);
        if (result === 'not_found') return notFound(reply);
        if (result === 'not_draft') return bad(reply, 'Compra paga não pode ser alterada. Desfaça o pagamento antes.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/purchases/delete_purchase',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const result = await repo.remove(request.body.id, request.sessionUserId!);
        if (result === 'not_found') return notFound(reply);
        if (result === 'not_draft') return bad(reply, 'Só o rascunho pode ser removido. Desfaça o pagamento antes.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-50 e RN-53: à vista; saídas para o fornecedor e para o freteiro na conta e data informadas.
  app.post<{ Body: { id: number; account_id: number; date: string } }>(
    '/purchases/pay_purchase',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['id', 'account_id', 'date'], properties: { id, account_id: id, date } } },
    },
    async (request, reply) => {
      const body = request.body;
      if (body.date > today()) return bad(reply, 'Pagamento com data futura ainda não é aceito.');
      try {
        const detail = await repo.get(body.id);
        if (!detail) return notFound(reply);
        if (detail.purchase.status !== 'draft') return bad(reply, 'Esta compra já está paga.');
        const account = (await repo.accounts()).find((item) => item.id === body.account_id);
        if (!account || !account.is_active) return bad(reply, 'Conta não encontrada ou desativada.');
        if (body.date < account.opening_date) return bad(reply, `A conta ${account.name} começa em ${br(account.opening_date)}. Use uma data a partir da abertura.`);
        const { totals } = pricePurchase({ ...detail.purchase, items: detail.items });
        if (totals.total_brl <= 0) return bad(reply, 'A compra está sem valor.');
        const result = await repo.pay(body.id, { account_id: body.account_id, date: body.date, goods_brl: totals.goods_brl, freight_brl: totals.freight_brl }, request.sessionUserId!);
        if (result === 'not_found') return notFound(reply);
        if (result === 'not_draft') return bad(reply, 'Esta compra já está paga.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/purchases/undo_purchase_payment',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const result = await repo.undoPayment(request.body.id, request.sessionUserId!);
        if (result === 'not_found') return notFound(reply);
        if (result === 'not_paid') return bad(reply, 'Esta compra não está paga.');
        if (result === 'has_receipts') return bad(reply, 'A compra já tem mercadoria recebida no estoque. O pagamento não pode ser desfeito.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-57: quantidade recebida dá entrada no estoque; o resto continua em trânsito.
  app.post<{ Body: { id: number; date: string; items: Array<{ item_id: number; quantity: number }> } }>(
    '/purchases/receive_purchase',
    {
      config: WRITE_RATE_LIMIT,
      bodyLimit: 32 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['id', 'date', 'items'],
          properties: {
            id,
            date,
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: { type: 'object', required: ['item_id', 'quantity'], properties: { item_id: id, quantity: nonNegative } },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (body.date > today()) return bad(reply, 'Recebimento com data futura não é aceito.');
      if (!body.items.some((item) => item.quantity > 0)) return bad(reply, 'Informe a quantidade recebida de pelo menos um item.');
      try {
        const result = await repo.receive(body.id, { date: body.date, items: body.items }, request.sessionUserId!);
        if (result === 'not_found') return notFound(reply);
        if (result === 'not_paid') return bad(reply, 'Só compra paga e ainda não recebida pode dar entrada no estoque.');
        if (result === 'too_much') return bad(reply, 'Quantidade recebida maior que a que falta receber.');
        stockChanged();
        return { success: true, status: result };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-53 e RN-56: tipo (fornecedor ou freteiro) e prazo de entrega no cadastro.
  app.post<{ Body: { supplier_id: number; supplier_kind: 'supplier' | 'freight'; lead_time_days: number | null } }>(
    '/suppliers/save_supplier_terms',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['supplier_id', 'supplier_kind'],
          properties: {
            supplier_id: id,
            supplier_kind: { type: 'string', enum: ['supplier', 'freight'] },
            lead_time_days: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 0, maximum: 365 }] },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      try {
        const saved = await repo.saveSupplierTerms(body.supplier_id, body.supplier_kind, body.lead_time_days ?? null, request.sessionUserId!);
        if (!saved) return reply.code(404).send({ success: false, message: 'Fornecedor não encontrado.' });
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
