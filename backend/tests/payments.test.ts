import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { InfinitePayClient, PaymentCheck } from '../src/infinitepay/infinitepay.client.js';
import type { JobContext } from '../src/jobs/worker.js';
import { PermanentJobError } from '../src/jobs/worker.js';
import type { PaymentsRepository } from '../src/payments/payments.repository.js';
import { createProcessPaymentHandler, PROCESS_PAYMENT_JOB, saleOrderIdFromNsu } from '../src/payments/process-payment.job.js';
import { webhooksRoutes } from '../src/payments/webhooks.routes.js';

const WEBHOOK = {
  items: [],
  amount: 10000,
  paid_amount: 10000,
  order_nsu: 'sale-order-259-pix',
  invoice_slug: 'd5tme7J2qH',
  capture_method: 'pix',
  transaction_nsu: 'fd8f681e-0000',
  receipt_url: 'https://recibo.infinitepay.io/x',
};

function fakeQueue() {
  const enqueued: Array<{ kind: string; payload: Record<string, unknown>; dedupeKey?: string }> = [];
  const keys = new Set<string>();
  return {
    enqueued,
    enqueue: async (kind: string, payload: Record<string, unknown>, options: { dedupeKey?: string } = {}) => {
      if (options.dedupeKey && keys.has(options.dedupeKey)) return null;
      if (options.dedupeKey) keys.add(options.dedupeKey);
      enqueued.push({ kind, payload, dedupeKey: options.dedupeKey });
      return String(enqueued.length);
    },
  };
}

function fakeRepo(overrides: Partial<PaymentsRepository> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const repo: PaymentsRepository = {
    findPayment: async () => ({ paymentId: '77', saleOrderId: '259', totalAmount: 100, status: 'pending' }),
    saveWebhookEvent: async (...args) => (calls.push(['saveWebhookEvent', args]), true),
    processPayment: async (...args) => (calls.push(['processPayment', args]), { success: true, payment_id: 77, stock_deducted: true }),
    setPaymentMethod: async (...args) => void calls.push(['setPaymentMethod', args]),
    ...overrides,
  };
  return { repo, calls };
}

const paid: PaymentCheck = { success: true, paid: true, amount: 10000, paidAmount: 10350, installments: 3, captureMethod: 'credit_card' };
const fakeInfinitePay = (check: PaymentCheck = paid): InfinitePayClient & { checks: unknown[] } => {
  const checks: unknown[] = [];
  return {
    checks,
    paymentCheck: async (input) => (checks.push(input), check),
    createCheckoutLink: async () => ({ url: 'https://checkout.infinitepay.io/x', raw: {} }),
  };
};

const context = (queue = fakeQueue()) => ({ queue, ctx: { job: {} as JobContext['job'], enqueue: queue.enqueue } as JobContext });

// ── Rota do webhook ────────────────────────────────────────────────────────────

async function webhookApp(repo: PaymentsRepository, queue = fakeQueue()) {
  const app = Fastify();
  await app.register(webhooksRoutes, { prefix: '/webhooks', repo, queue });
  return { app, queue };
}

test('webhook válido é gravado, enfileirado e respondido na hora', async () => {
  const { repo, calls } = fakeRepo();
  const { app, queue } = await webhookApp(repo);
  const response = await app.inject({ method: 'POST', url: '/webhooks/infinitepay', payload: WEBHOOK });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls[0], ['saveWebhookEvent', ['infinitepay', WEBHOOK.transaction_nsu, WEBHOOK]]);
  assert.equal(queue.enqueued[0].kind, PROCESS_PAYMENT_JOB);
  assert.equal(queue.enqueued[0].dedupeKey, `infinitepay:${WEBHOOK.transaction_nsu}`);
});

test('webhook reenviado não gera segunda tarefa', async () => {
  const { app, queue } = await webhookApp(fakeRepo().repo);
  await app.inject({ method: 'POST', url: '/webhooks/infinitepay', payload: WEBHOOK });
  const again = await app.inject({ method: 'POST', url: '/webhooks/infinitepay', payload: WEBHOOK });
  assert.equal(again.statusCode, 200);
  assert.equal(queue.enqueued.length, 1);
});

test('webhook sem transaction_nsu é recusado', async () => {
  const { app, queue } = await webhookApp(fakeRepo().repo);
  const { transaction_nsu: _omit, ...invalid } = WEBHOOK;
  const response = await app.inject({ method: 'POST', url: '/webhooks/infinitepay', payload: invalid });
  assert.equal(response.statusCode, 400);
  assert.equal(queue.enqueued.length, 0);
});

test('falha ao gravar responde 400 para a InfinitePay reenviar', async () => {
  const { repo } = fakeRepo({ saveWebhookEvent: async () => Promise.reject(new Error('db fora')) });
  const { app } = await webhookApp(repo);
  const response = await app.inject({ method: 'POST', url: '/webhooks/infinitepay', payload: WEBHOOK });
  assert.equal(response.statusCode, 400);
});

// ── Processamento ──────────────────────────────────────────────────────────────

test('extrai o id do pedido do order_nsu', () => {
  assert.equal(saleOrderIdFromNsu('sale-order-259-pix'), '259');
  assert.equal(saleOrderIdFromNsu('outra-coisa'), null);
});

test('confirma com a InfinitePay, processa com os valores confirmados e agenda a etiqueta', async () => {
  const { repo, calls } = fakeRepo();
  const infinitePay = fakeInfinitePay();
  const { queue, ctx } = context();
  const handler = createProcessPaymentHandler({ infinitePay, repo, now: () => new Date('2026-10-28T12:00:00Z') });

  const result = await handler(WEBHOOK, ctx);

  assert.deepEqual(infinitePay.checks, [{ orderNsu: 'sale-order-259-pix', transactionNsu: 'fd8f681e-0000', slug: 'd5tme7J2qH' }]);
  const payload = calls.find(([name]) => name === 'processPayment')![1][0] as Record<string, any>;
  assert.equal(payload.id, 'infinitepay-fd8f681e-0000', 'mesmo id de evento da Hyperflow');
  assert.equal(payload.data.amount, 10000);
  assert.equal(payload.data.paidAmount, 10350, 'valor vem da consulta, não do corpo do webhook');
  assert.equal(payload.data.metadata.sale_order_id, 259);
  assert.deepEqual(calls.find(([name]) => name === 'setPaymentMethod')![1], ['77', 'credit_card']);
  assert.equal(queue.enqueued[0].kind, 'shipping.create_label');
  assert.equal(queue.enqueued[0].dedupeKey, 'label:259');
  assert.equal(queue.enqueued[0].payload.sale_order_id, '259');
  assert.equal((result as Record<string, unknown>).stock_deducted, true);
});

test('pagamento não confirmado pela InfinitePay tenta de novo e não processa', async () => {
  const { repo, calls } = fakeRepo();
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay({ ...paid, paid: false }), repo });
  await assert.rejects(handler(WEBHOOK, context().ctx), (error) => !(error instanceof PermanentJobError));
  assert.equal(calls.filter(([name]) => name === 'processPayment').length, 0);
});

test('order_nsu sem id do pedido é falha definitiva', async () => {
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay(), repo: fakeRepo().repo });
  await assert.rejects(handler({ ...WEBHOOK, order_nsu: 'abc' }, context().ctx), PermanentJobError);
});

test('pagamento já processado garante a etiqueta (a tarefa confere se já existe)', async () => {
  const { repo, calls } = fakeRepo({ processPayment: async () => ({ success: true, duplicate: true, already_processed: true }) });
  const { queue, ctx } = context();
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay(), repo });
  assert.deepEqual(await handler(WEBHOOK, ctx), { duplicate: true, sale_order_id: '259' });
  assert.equal(queue.enqueued[0].dedupeKey, 'label:259');
  assert.equal(calls.filter(([name]) => name === 'setPaymentMethod').length, 0);
});

test('evento gravado sem processar (antes da migration) é falha definitiva', async () => {
  const { repo } = fakeRepo({ processPayment: async () => ({ success: true, duplicate: true, already_processed: false }) });
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay(), repo });
  await assert.rejects(handler(WEBHOOK, context().ctx), PermanentJobError);
});

test('sem pagamento criado para o order_nsu é falha definitiva', async () => {
  const { repo } = fakeRepo({ findPayment: async () => null });
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay(), repo });
  await assert.rejects(handler(WEBHOOK, context().ctx), PermanentJobError);
});

test('valor confirmado menor que o pedido é recusado', async () => {
  const { repo, calls } = fakeRepo();
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay({ ...paid, amount: 9999 }), repo });
  await assert.rejects(handler(WEBHOOK, context().ctx), /menor que o do pedido/);
  assert.equal(calls.filter(([name]) => name === 'processPayment').length, 0);
});

test('falha ao gravar a forma de pagamento não impede a etiqueta', async () => {
  const { repo } = fakeRepo({ setPaymentMethod: async () => Promise.reject(new Error('check constraint')) });
  const { queue, ctx } = context();
  await createProcessPaymentHandler({ infinitePay: fakeInfinitePay(), repo })(WEBHOOK, ctx);
  assert.equal(queue.enqueued[0].kind, 'shipping.create_label');
});

test('banco recusando o pagamento faz tentar de novo', async () => {
  const { repo } = fakeRepo({ processPayment: async () => ({ success: false, reason: 'payment_not_found' }) });
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay(), repo });
  await assert.rejects(handler(WEBHOOK, context().ctx), /recusou/);
});

test('método fora da lista aceita pelo banco é gravado como checkout', async () => {
  const { repo, calls } = fakeRepo();
  const handler = createProcessPaymentHandler({ infinitePay: fakeInfinitePay({ ...paid, captureMethod: 'debit_card' }), repo });
  await handler(WEBHOOK, context().ctx);
  assert.deepEqual(calls.find(([name]) => name === 'setPaymentMethod')![1], ['77', 'checkout']);
});
