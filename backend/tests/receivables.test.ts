import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { ReceivableRow, ReceivablesRepository } from '../src/finance/receivables.repository.js';
import { receivableStatus } from '../src/finance/receivables.routes.js';
import { feePct, feeValue, termsProblem, toSaleTerms } from '../src/finance/sales.js';
import { createFiadoReminderHandler } from '../src/reminders/fiado-reminder.job.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

const fees = [
  { account_id: 2, method: 'credit_card' as const, installments: 3, fee_pct: 7.54 },
  { account_id: 2, method: 'credit_card' as const, installments: 1, fee_pct: 4.38 },
];
const accounts = [
  { id: 1, name: 'Mercado Pago', is_active: true, is_central: true, opening_date: '2026-11-07' },
  { id: 2, name: 'InfinitePay', is_active: true, is_central: false, opening_date: '2026-11-07' },
  { id: 3, name: 'Antiga', is_active: false, is_central: false, opening_date: '2026-01-01' },
];

test('taxa: cartão 3x com 7,54% sobre o pedido; Pix e fiado sem taxa', () => {
  const pct = feePct(fees, { method: 'credit_card', account_id: 2, installments: 3 });
  assert.equal(pct, 7.54);
  assert.equal(feeValue(1000, pct), 75.4);
  assert.equal(feePct(fees, { method: 'pix', account_id: 2, installments: 1 }), 0);
  assert.equal(feePct(fees, { method: 'fiado', account_id: null, installments: 1 }), 0);
  // Parcela sem linha na tabela: sem taxa.
  assert.equal(feePct(fees, { method: 'credit_card', account_id: 2, installments: 5 }), 0);
});

test('condições: conta ativa para Pix/cartão; fiado com vencimento e sem entrega', () => {
  const ctx = { today: '2026-11-08', accounts, includeDelivery: false };
  assert.equal(termsProblem(toSaleTerms({ method: 'pix', account_id: 1 })!, ctx), null);
  assert.match(termsProblem(toSaleTerms({ method: 'pix', account_id: 3 })!, ctx)!, /desativada/);
  assert.match(termsProblem(toSaleTerms({ method: 'credit_card' })!, ctx)!, /conta/);
  assert.match(termsProblem(toSaleTerms({ method: 'fiado' })!, ctx)!, /vencimento/);
  assert.match(termsProblem(toSaleTerms({ method: 'fiado', due_date: '2026-11-07' })!, ctx)!, /antes de hoje/);
  assert.match(termsProblem(toSaleTerms({ method: 'fiado', due_date: '2026-11-20' })!, { ...ctx, includeDelivery: true })!, /sem entrega/);
  assert.equal(termsProblem(toSaleTerms({ method: 'fiado', due_date: '2026-11-20', account_id: 1 })!, ctx), null);
  // Fiado ignora conta e parcelas; Pix ignora parcelas.
  assert.deepEqual(toSaleTerms({ method: 'fiado', due_date: '2026-11-20', account_id: 1, installments: 3 }), {
    method: 'fiado', account_id: null, installments: 1, due_date: '2026-11-20',
  });
  assert.equal(toSaleTerms({ method: 'pix', account_id: 1, installments: 6 })!.installments, 1);
});

test('situação do fiado: a vencer, vence hoje, vencido com dias de atraso', () => {
  assert.deepEqual(receivableStatus('2026-11-10', '2026-11-08', false), { status: 'open', days_late: 0 });
  assert.deepEqual(receivableStatus('2026-11-08', '2026-11-08', false), { status: 'due_today', days_late: 0 });
  assert.deepEqual(receivableStatus('2026-10-30', '2026-11-08', false), { status: 'overdue', days_late: 9 });
  assert.deepEqual(receivableStatus('2026-10-30', '2026-11-08', true), { status: 'settled', days_late: 0 });
});

test('lembrete: só no dia do vencimento, só para o proprietário, um por fiado', async () => {
  const sent: Array<{ kind: string; payload: Record<string, unknown> }> = [];
  const handler = createFiadoReminderHandler({
    dueBy: async () => [
      { sale_order_id: 10, client_name: 'Ana', client_phone: '11999990000', sale_date: '2026-10-20', due_date: '2026-11-08', open_amount: 350 },
      { sale_order_id: 11, client_name: 'Bia', client_phone: '11988880000', sale_date: '2026-10-01', due_date: '2026-11-01', open_amount: 90 },
    ],
    ownerPhones: ['5511977776666'],
    now: () => new Date('2026-11-08T12:00:00Z'),
  });
  const result = await handler({}, {
    enqueue: async (kind: string, payload: Record<string, unknown>) => {
      sent.push({ kind, payload });
      return 'job-1';
    },
  } as never);
  assert.deepEqual(result, { due_today: 1, queued: 1 });
  const message = sent[0].payload as { reason: string; body: Record<string, unknown> };
  assert.equal(JSON.stringify(message).includes('5511977776666'), true);
  assert.equal(JSON.stringify(message).includes('11988880000'), false);

  const none = createFiadoReminderHandler({ dueBy: async () => [], ownerPhones: ['5511977776666'] });
  assert.deepEqual(await none({}, { enqueue: async () => 'x' } as never), { due_today: 0, queued: 0 });
});

// ── Rotas ─────────────────────────────────────────────────────────────────────

const receivable = (overrides: Partial<ReceivableRow>): ReceivableRow => ({
  id: 1,
  sale_order_id: 50,
  client_id: 9,
  client_name: 'Ana',
  client_phone: '11999990000',
  seller_name: 'Vendedor',
  sale_date: '2026-10-20',
  amount: 500,
  received: 200,
  last_received_on: '2026-11-01',
  due_date: '2026-11-07',
  origin: 'sale',
  settled_on: null,
  created_by_email: null,
  ...overrides,
});

function makeReceivablesRepo() {
  const calls: Array<[string, unknown[]]> = [];
  const track = <T>(name: string, result: T) => async (...args: unknown[]) => {
    calls.push([name, args]);
    return result;
  };
  const repo: ReceivablesRepository = {
    list: track('list', [receivable({})]),
    receipts: track('receipts', []),
    accounts: track('accounts', accounts),
    receive: track('receive', { settled: true }),
    undoReceipt: track('undoReceipt', 'deleted' as const),
    findManualSale: async (id: number) =>
      id === 50
        ? { sale_order_id: 50, client_name: 'Ana', client_phone: null, products: null, sale_date: '2026-10-20', total: 500, payment_method: 'Dinheiro', blocker: null }
        : id === 51
          ? { sale_order_id: 51, client_name: 'Bia', client_phone: null, products: null, sale_date: '2026-10-20', total: 80, payment_method: 'pix', blocker: 'Esta venda já entrou no caixa de uma conta.' }
          : null,
    searchManualSales: track('searchManualSales', [
      { sale_order_id: 50, client_name: 'Ana', client_phone: '11999990000', sale_date: '2026-10-20', total: 500, payment_method: 'Dinheiro', products: 'Whey', blocker: null },
    ]),
    markAsFiado: track('markAsFiado', 'marked' as const),
    processAcquisition: track('processAcquisition', undefined),
    fees: track('fees', fees),
    saveFees: track('saveFees', undefined),
    openDueBy: track('openDueBy', []),
  };
  return { repo, calls };
}

async function setup() {
  const receivables = makeReceivablesRepo();
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    receivablesRepo: receivables.repo,
  });
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url: `/website/finance/${url}`, headers: AUTH_HEADERS, payload });
  return { app, post, calls: receivables.calls };
}

test('receber: até o que falta, conta ativa; quitado processa a atribuição', async () => {
  const { app, post, calls } = await setup();
  const base = { receivable_id: 1, account_id: 1, amount: 300, date: '2026-11-07' };
  const over = await post('receive_receivable', { ...base, amount: 300.01 });
  assert.equal(over.statusCode, 400);
  assert.match(over.json().message, /Falta receber/);
  assert.equal((await post('receive_receivable', { ...base, account_id: 3 })).statusCode, 400);
  assert.equal((await post('receive_receivable', { ...base, date: '2099-01-01' })).statusCode, 400);
  assert.equal((await post('receive_receivable', { ...base, receivable_id: 99 })).statusCode, 404);
  const ok = await post('receive_receivable', base);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().settled, true);
  assert.deepEqual(calls.find(([name]) => name === 'processAcquisition')![1], [50]);
  await app.close();
});

test('lista: situação e saldo em aberto de cada fiado', async () => {
  const { app, post } = await setup();
  const res = await post('list_receivables');
  assert.equal(res.statusCode, 200);
  const [row] = res.json().receivables;
  assert.equal(row.open_amount, 300);
  assert.ok(['overdue', 'due_today', 'open'].includes(row.status));
  await app.close();
});

test('marcar venda antiga como fiado: só venda manual elegível', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('mark_sale_fiado', { sale_order_id: 99, due_date: '2026-11-30' })).statusCode, 404);
  const blocked = await post('mark_sale_fiado', { sale_order_id: 51, due_date: '2026-11-30' });
  assert.equal(blocked.statusCode, 400);
  assert.match(blocked.json().message, /caixa/);
  assert.equal((await post('mark_sale_fiado', { sale_order_id: 50, due_date: '2026-11-30' })).statusCode, 200);
  assert.deepEqual(calls.find(([name]) => name === 'markAsFiado')![1].slice(0, 2), [50, '2026-11-30']);
  await app.close();
});

test('taxas: Pix sem parcelas, parcela repetida recusada', async () => {
  const { app, post } = await setup();
  assert.equal((await post('save_payment_fees', { account_id: 2, method: 'pix', rows: [{ installments: 2, fee_pct: 1 }] })).statusCode, 400);
  assert.equal((await post('save_payment_fees', { account_id: 2, method: 'credit_card', rows: [{ installments: 2, fee_pct: 1 }, { installments: 2, fee_pct: null }] })).statusCode, 400);
  assert.equal((await post('save_payment_fees', { account_id: 2, method: 'credit_card', rows: [{ installments: 2, fee_pct: 5.9 }] })).statusCode, 200);
  const options = await post('get_sale_payment_options');
  assert.deepEqual(options.json().accounts.map((item: { name: string }) => item.name), ['Mercado Pago', 'InfinitePay']);
  await app.close();
});

test('busca de venda manual: repassa o termo e exige texto', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('search_manual_sales', { q: '' })).statusCode, 400);
  const res = await post('search_manual_sales', { q: 'ana' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().sales[0].sale_order_id, 50);
  assert.deepEqual(calls.find(([name]) => name === 'searchManualSales')![1], ['ana']);
  await app.close();
});
