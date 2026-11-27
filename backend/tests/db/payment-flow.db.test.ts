import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import type { InfinitePayClient, PaymentCheck } from '../../src/infinitepay/infinitepay.client.js';
import type { JobContext } from '../../src/jobs/worker.js';
import { PermanentJobError } from '../../src/jobs/worker.js';
import type { MelhorEnvioShippingClient } from '../../src/melhor-envio/melhor-envio.client.js';
import { createPgPaymentsRepository } from '../../src/payments/payments.repository.js';
import { createProcessPaymentHandler } from '../../src/payments/process-payment.job.js';
import { createLabelHandler } from '../../src/shipping/create-label.job.js';
import { createPgShippingRepository } from '../../src/shipping/shipping.repository.js';

// Pagamento → estoque → etiqueta contra as funções REAIS de produção, carregadas no Postgres
// do Docker (supabase/schema/production.sql). Nunca roda contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());

const ORDER = 501;
const NSU = `sale-order-${ORDER}-pix`;

beforeEach(async () => {
  if (!url) return;
  await pool.query(`
    truncate orders.abacatepay_webhook_events, orders.sale_order_tracking, inventory.stock_movements,
             inventory.stock_balances, hub.shipments, crm.client_consents, crm.client_consent_events,
             contacts.athlete_sale_attributions, contacts.athlete_leads cascade;
    delete from orders.abacatepay_payments; delete from orders.sale_order_items; delete from orders.sale_orders;
    delete from contacts.clients; delete from catalog.products; delete from catalog.product_groups; delete from contacts.contact_types;
    insert into contacts.contact_types (id, name) overriding system value values (1, 'Cliente');
    insert into contacts.clients (id, contact_type_id, full_name, phone, cpf, main_street, main_number,
                                  main_neighborhood, main_city, main_state, main_zip_code) overriding system value values (1, 1, 'Ana Souza', '+55 11 98888-7777', '12345678900', 'Rua B', '2', 'Bela Vista', 'São Paulo', 'SP', '01310-100');
    insert into catalog.product_groups (id, name) overriding system value values (5, 'Suplementos');
    insert into catalog.products (id, code, name, group_id) overriding system value values (10, 'P10', 'Produto Teste', 5);
    insert into orders.sale_orders (id, client_id, status, subtotal, total_amount) overriding system value values (${ORDER}, 1, 'confirmed', 300, 300), (${ORDER + 1}, 1, 'confirmed', 300, 300);
    insert into orders.sale_order_items (id, sale_order_id, product_id, quantity, unit_price) overriding system value values (1, ${ORDER}, 10, 2, 150), (2, ${ORDER + 1}, 10, 2, 150);
    insert into orders.abacatepay_payments (id, sale_order_id, external_id, payment_method, total_amount) overriding system value values (1, ${ORDER}, '${NSU}', 'infinitepay', 300), (2, ${ORDER + 1}, 'sale-order-${ORDER + 1}-pix', 'infinitepay', 300);
  `);
});

const WEBHOOK = { order_nsu: NSU, transaction_nsu: 'tx-1', invoice_slug: 'slug-1', capture_method: 'pix', amount: 30000 };

const infinitePay = (check: Partial<PaymentCheck> = {}): InfinitePayClient => ({
  paymentCheck: async () => ({ success: true, paid: true, amount: 30000, paidAmount: 30000, installments: 1, captureMethod: 'pix', ...check }),
  createCheckoutLink: async () => ({ url: 'https://x', raw: {} }),
});

function queue() {
  const jobs: Array<{ kind: string; payload: Record<string, unknown> }> = [];
  const keys = new Set<string>();
  const ctx = {
    enqueue: async (kind: string, payload: Record<string, unknown>, options: { dedupeKey?: string } = {}) => {
      if (options.dedupeKey && keys.has(options.dedupeKey)) return null;
      if (options.dedupeKey) keys.add(options.dedupeKey);
      jobs.push({ kind, payload });
      return String(jobs.length);
    },
  } as unknown as JobContext;
  return { jobs, ctx };
}

function melhorEnvio() {
  const calls: string[] = [];
  const declared: unknown[] = [];
  let generated = false;
  const client: MelhorEnvioShippingClient = {
    calculate: async (payload) => (calls.push('calculate'), declared.push(payload.products), [
      { id: 2, name: 'SEDEX', price: '35', company: { name: 'Correios' } },
      { id: 31, name: 'Loggi Express', price: '30', company: { name: 'Loggi' } },
    ]),
    addToCart: async () => (calls.push('addToCart'), { id: 'me-501' }),
    checkout: async () => (calls.push('checkout'), { purchase: { id: 'p1' } }),
    generate: async () => (calls.push('generate'), (generated = true), {}),
    getOrder: async () => ({
      id: 'me-501',
      status: calls.includes('checkout') ? 'released' : 'pending',
      generated_at: generated ? '2026-10-28T12:00:00Z' : null,
      tracking: generated ? 'LG123BR' : null,
      protocol: 'ORD-1',
      files: { '1': { pdf: 'https://me/label.pdf' } },
    }),
    tracking: async () => ({}),
  };
  return { client, calls, declared };
}

const labelHandler = (client: MelhorEnvioShippingClient) =>
  createLabelHandler({ repo: createPgShippingRepository(pool), melhorEnvio: client, fallbackEmail: 'ops@x.com', sleep: async () => {} });

test('pagamento confirmado: pedido pago, estoque baixado, etiqueta gravada e mensagem agendada', { skip }, async () => {
  const { jobs, ctx } = queue();
  const result = (await createProcessPaymentHandler({ infinitePay: infinitePay(), repo: createPgPaymentsRepository(pool) })(WEBHOOK, ctx)) as Record<string, unknown>;
  assert.equal(result.stock_deducted, true);

  const { rows: [order] } = await pool.query('select status from orders.sale_orders where id = $1', [ORDER]);
  assert.equal(order.status, 'paid');
  const { rows: [payment] } = await pool.query('select status, payment_type, stock_deducted_at is not null as deducted from orders.abacatepay_payments where id = 1');
  assert.deepEqual(payment, { status: 'paid', payment_type: 'pix', deducted: true });
  const { rows: [balance] } = await pool.query('select quantity::int from inventory.stock_balances where product_id = 10');
  assert.equal(balance.quantity, -2);

  assert.equal(jobs[0].kind, 'shipping.create_label');
  const me = melhorEnvio();
  const label = (await labelHandler(me.client)(jobs[0].payload, ctx)) as Record<string, unknown>;
  assert.equal(label.tracking_code, 'LG123BR');
  assert.deepEqual(me.declared[0], [{ name: 'Capa de Cel', quantity: 1, unitary_value: 100, height: 8, width: 11, length: 16, weight: 0.1 }]);

  const { rows: [tracking] } = await pool.query(
    'select tracking_code, carrier_name, melhor_envio_order_id, label_pdf_url from orders.sale_order_tracking where sale_order_id = $1',
    [ORDER],
  );
  assert.deepEqual(tracking, { tracking_code: 'LG123BR', carrier_name: 'Loggi', melhor_envio_order_id: 'me-501', label_pdf_url: 'https://me/label.pdf' });
  assert.deepEqual(jobs[1].payload, {
    reason: 'pagamento_aprovado',
    body: { phone: '5511988887777', first_name: 'Ana', order_id: String(ORDER), track_id: 'LG123BR', transportadora: 'Loggi - Loggi express' },
  });
});

test('pagamento confirmado de lead de parceiro: venda atribuída ao parceiro', { skip }, async () => {
  await pool.query(`
    insert into contacts.athletes (id, name, profile_type) overriding system value values (7, 'Parceiro Teste', 'site')
      on conflict (id) do nothing;
    insert into contacts.athlete_leads (athlete_id, phone, created_at) values (7, '5511988887777', now() - interval '1 day');
  `);
  const { ctx } = queue();
  await createProcessPaymentHandler({ infinitePay: infinitePay(), repo: createPgPaymentsRepository(pool) })(WEBHOOK, ctx);

  const { rows } = await pool.query('select athlete_id::int, sale_order_id::int, sale_amount::float8 from contacts.athlete_sale_attributions');
  assert.deepEqual(rows, [{ athlete_id: 7, sale_order_id: ORDER, sale_amount: 300 }]);
});

test('webhook repetido: não baixa estoque de novo nem compra segunda etiqueta', { skip }, async () => {
  const handler = createProcessPaymentHandler({ infinitePay: infinitePay(), repo: createPgPaymentsRepository(pool) });
  const { jobs, ctx } = queue();
  await handler(WEBHOOK, ctx);
  await labelHandler(melhorEnvio().client)(jobs[0].payload, ctx);

  const again = queue();
  assert.deepEqual(await handler(WEBHOOK, again.ctx), { duplicate: true, sale_order_id: String(ORDER) });
  const me = melhorEnvio();
  const label = (await labelHandler(me.client)(again.jobs[0].payload, again.ctx)) as Record<string, unknown>;
  assert.equal(label.already_done, true);
  assert.deepEqual(me.calls, []);

  const { rows: [balance] } = await pool.query('select quantity::int from inventory.stock_balances where product_id = 10');
  assert.equal(balance.quantity, -2);
});

test('pedido já etiquetado pela Hyperflow: não gera outra etiqueta', { skip }, async () => {
  await pool.query(
    "insert into orders.sale_order_tracking (id, sale_order_id, status, melhor_envio_order_id) overriding system value values (1, $1, 'released', 'me-hyperflow')",
    [ORDER],
  );
  const me = melhorEnvio();
  const { ctx, jobs } = queue();
  assert.deepEqual(await labelHandler(me.client)({ sale_order_id: String(ORDER) }, ctx), {
    already_shipped: true,
    melhor_envio_order_id: 'me-hyperflow',
  });
  assert.deepEqual(me.calls, []);
  assert.equal(jobs.length, 0, 'sem mensagem: a Hyperflow já avisou');
});

test('valor pago menor que o pedido: não marca como pago', { skip }, async () => {
  const handler = createProcessPaymentHandler({ infinitePay: infinitePay({ amount: 100 }), repo: createPgPaymentsRepository(pool) });
  await assert.rejects(handler(WEBHOOK, queue().ctx), PermanentJobError);
  const { rows: [order] } = await pool.query('select status from orders.sale_orders where id = $1', [ORDER]);
  assert.equal(order.status, 'confirmed');
});

test('order_nsu de outro pedido não é aceito', { skip }, async () => {
  await pool.query("update orders.abacatepay_payments set external_id = 'sale-order-999-pix' where id = 2");
  const handler = createProcessPaymentHandler({ infinitePay: infinitePay(), repo: createPgPaymentsRepository(pool) });
  await assert.rejects(handler({ ...WEBHOOK, order_nsu: 'sale-order-999-pix' }, queue().ctx), /pertence ao pedido/);
});

test('migration: evento gravado sem pagamento é processado no reenvio', { skip }, async () => {
  const repo = createPgPaymentsRepository(pool);
  const event = (externalId: string) => ({
    id: 'infinitepay-tx-late',
    event: 'checkout.completed',
    data: { id: externalId, externalId, status: 'PAID', metadata: {} },
  });
  // Primeira chegada: o pagamento ainda não existe.
  const first = await repo.processPayment(event('sale-order-777-pix'));
  assert.equal(first?.success, false);

  // O pagamento passa a existir; o reenvio do mesmo evento agora processa.
  await pool.query("update orders.abacatepay_payments set external_id = 'sale-order-777-pix' where id = 2");
  const retry = await repo.processPayment(event('sale-order-777-pix'));
  assert.equal(retry?.success, true);
  assert.equal(retry?.duplicate, false);

  const third = await repo.processPayment(event('sale-order-777-pix'));
  assert.deepEqual([third?.duplicate, third?.already_processed], [true, true]);
});
