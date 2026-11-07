import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { replenishmentFor, type ReplenishmentRaw } from '../src/inventory/replenishment.js';
import type { PurchaseDetail, PurchasesRepository } from '../src/purchases/purchases.repository.js';
import { expectedDelivery, pricePurchase, purchaseProblem, type PurchaseInput } from '../src/purchases/purchases.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

const base: PurchaseInput = {
  supplier_id: 1,
  order_date: '2026-11-07',
  currency: 'USD',
  exchange_rate: 5,
  exchange_rate_source: 'ptax',
  freight_supplier_id: 9,
  freight_mode: 'percent',
  freight_value: 30,
  expected_delivery: null,
  notes: null,
  items: [
    { product_id: 1, quantity: 100, unit_price: 20 }, // US$ 2.000 = 20% da compra
    { product_id: 2, quantity: 80, unit_price: 100 }, // US$ 8.000
  ],
};

test('compra de US$ 10.000 com freteiro a 30%: frete de US$ 3.000 rateado pelo valor', () => {
  const { items, totals } = pricePurchase(base);
  assert.equal(totals.goods, 10_000);
  assert.equal(totals.freight, 3_000);
  assert.equal(totals.goods_brl, 50_000);
  assert.equal(totals.freight_brl, 15_000);
  // Item de 20% absorve US$ 600 = R$ 3.000.
  assert.equal(items[0].freight_share, 3_000);
  // Custo final = preço × cotação + frete do item ÷ quantidade = 20 × 5 + 3.000 ÷ 100.
  assert.equal(items[0].final_unit_cost, 130);
  assert.equal(items[1].final_unit_cost, 100 * 5 + 12_000 / 80);
});

test('compra em real funciona sem cotação; frete fechado', () => {
  const { items, totals } = pricePurchase({
    ...base,
    currency: 'BRL',
    exchange_rate: null,
    freight_mode: 'fixed',
    freight_value: 100,
    items: [{ product_id: 1, quantity: 10, unit_price: 50 }],
  });
  assert.equal(totals.total_brl, 600);
  assert.equal(items[0].final_unit_cost, 60);
  assert.equal(purchaseProblem({ ...base, currency: 'BRL', exchange_rate: null }), null);
});

test('validação da compra', () => {
  assert.match(purchaseProblem({ ...base, exchange_rate: null })!, /cotação/);
  assert.match(purchaseProblem({ ...base, items: [] })!, /produto/);
  assert.match(purchaseProblem({ ...base, freight_supplier_id: null })!, /freteiro/);
  assert.match(purchaseProblem({ ...base, freight_value: 0 })!, /frete/);
  assert.match(purchaseProblem({ ...base, items: [base.items[0], base.items[0]] })!, /duas vezes/);
  assert.equal(expectedDelivery('2026-11-25', 10), '2026-12-05');
  assert.equal(expectedDelivery('2026-11-25', null), null);
});

const raw = (overrides: Partial<ReplenishmentRaw>): ReplenishmentRaw => ({
  product_id: 1,
  name: 'Whey',
  code: 'W1',
  brand_name: null,
  supplier_name: null,
  lead_time_days: 15,
  available: 10,
  in_transit: 0,
  sold_30d: 60,
  stock_value: 1000,
  next_cost: 100,
  safety_stock: 5,
  coverage_days: 30,
  min_order: null,
  order_multiple: null,
  ...overrides,
});

test('reposição: abaixo do ponto aparece com a quantidade sugerida', () => {
  // consumo 2/dia; ponto = 2 × 15 + 5 = 35; posição 10 → comprar 2 × (15 + 30) + 5 − 10 = 85.
  const row = replenishmentFor(raw({}));
  assert.equal(row.daily_usage, 2);
  assert.equal(row.reorder_point, 35);
  assert.equal(row.below_reorder, true);
  assert.equal(row.suggested, 85);
  // Múltiplo de 12 e pedido mínimo de 100.
  assert.equal(replenishmentFor(raw({ order_multiple: 12 })).suggested, 96);
  assert.equal(replenishmentFor(raw({ order_multiple: 12, min_order: 100 })).suggested, 108);
  // Em trânsito conta: posição 40 > 35, nada a comprar.
  assert.equal(replenishmentFor(raw({ in_transit: 30 })).suggested, 0);
  // Sem venda e sem estoque de segurança: nada.
  assert.equal(replenishmentFor(raw({ sold_30d: 0, safety_stock: null })).suggested, 0);
  assert.equal(replenishmentFor(raw({ lead_time_days: null })).missing_lead_time, true);
});

// ── Rotas ─────────────────────────────────────────────────────────────────────

const detail = (status: PurchaseDetail['purchase']['status'], received = 0): PurchaseDetail => ({
  purchase: {
    id: 7,
    supplier_id: 1,
    supplier_name: 'Fornecedor',
    order_date: '2026-11-01',
    status,
    currency: 'USD',
    exchange_rate: 5,
    exchange_rate_source: 'ptax',
    freight_supplier_id: 9,
    freight_supplier_name: 'Freteiro',
    freight_mode: 'percent',
    freight_value: 30,
    expected_delivery: null,
    paid_on: null,
    payment_account_id: null,
    payment_account_name: null,
    received_on: null,
    notes: null,
    items_count: 1,
    quantity: 100,
    received_quantity: received,
    total_brl: 13_000,
    open_brl: 13_000,
    created_by_email: null,
  },
  items: [{ id: 70, product_id: 1, product_name: 'Whey', product_code: 'W', quantity: 100, unit_price: 20, freight_share: 3000, final_unit_cost: 130, received_quantity: received }],
  payments: [],
});

function makePurchasesRepo(status: PurchaseDetail['purchase']['status'] = 'draft') {
  const calls: Array<[string, unknown[]]> = [];
  const track = <T>(name: string, result: T) => async (...args: unknown[]) => {
    calls.push([name, args]);
    return result;
  };
  const repo: PurchasesRepository = {
    list: track('list', []),
    get: async (id: number) => (id === 7 ? detail(status) : null),
    suppliers: track('suppliers', [
      { id: 1, name: 'Fornecedor', supplier_kind: 'supplier', lead_time_days: 20, is_active: true },
      { id: 9, name: 'Freteiro', supplier_kind: 'freight', lead_time_days: null, is_active: true },
    ]),
    accounts: track('accounts', [{ id: 1, name: 'Mercado Pago', is_active: true, opening_date: '2026-11-01' }]),
    create: track('create', 3),
    update: track('update', 'updated' as const),
    remove: track('remove', 'deleted' as const),
    pay: track('pay', 'paid' as const),
    undoPayment: track('undoPayment', 'undone' as const),
    receive: track('receive', 'partial' as const),
    inTransit: track('inTransit', []),
    saveSupplierTerms: track('saveSupplierTerms', true),
  };
  return { repo, calls };
}

async function setup(status: PurchaseDetail['purchase']['status'] = 'draft') {
  const purchases = makePurchasesRepo(status);
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    purchases: { repo: purchases.repo, exchangeRates: { usdBrl: async () => ({ rate: 5.5013, quoted_on: '2026-11-06' }) } },
  });
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url: `/website/purchases/${url}`, headers: AUTH_HEADERS, payload });
  return { app, post, calls: purchases.calls };
}

test('criar compra: calcula o custo final e a entrega prevista pelo prazo do fornecedor', async () => {
  const { app, post, calls } = await setup();
  const res = await post('create_purchase', base);
  assert.equal(res.statusCode, 200);
  const [input, items] = calls.find(([name]) => name === 'create')![1] as [PurchaseInput, Array<{ final_unit_cost: number }>];
  assert.equal(input.expected_delivery, '2026-11-27');
  assert.equal(items[0].final_unit_cost, 130);
  assert.equal((await post('create_purchase', { ...base, exchange_rate: null })).statusCode, 400);
  await app.close();
});

test('pagar: saídas de mercadoria e frete em reais; data futura recusada', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('pay_purchase', { id: 7, account_id: 1, date: '2099-01-01' })).statusCode, 400);
  assert.equal((await post('pay_purchase', { id: 7, account_id: 1, date: '2026-10-01' })).statusCode, 400);
  const ok = await post('pay_purchase', { id: 7, account_id: 1, date: '2026-11-05' });
  assert.equal(ok.statusCode, 200);
  const [, payment] = calls.find(([name]) => name === 'pay')![1] as [number, { goods_brl: number; freight_brl: number }];
  assert.equal(payment.goods_brl, 10_000);
  assert.equal(payment.freight_brl, 3_000);
  await app.close();
});

test('cotação: busca a PTAX e devolve o dia usado', async () => {
  const { app, post } = await setup();
  const res = await post('get_exchange_rate', { date: '2026-11-07' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, rate: 5.5013, quoted_on: '2026-11-06' });
  await app.close();
});

test('receber: exige alguma quantidade', async () => {
  const { app, post } = await setup('confirmed');
  assert.equal((await post('receive_purchase', { id: 7, date: '2026-11-05', items: [{ item_id: 70, quantity: 0 }] })).statusCode, 400);
  const ok = await post('receive_purchase', { id: 7, date: '2026-11-05', items: [{ item_id: 70, quantity: 40 }] });
  assert.equal(ok.json().status, 'partial');
  await app.close();
});
