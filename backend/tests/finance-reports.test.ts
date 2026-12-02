import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { buildIncomeStatement, type IncomeMonthRaw } from '../src/dashboard/income-statement.js';
import { addMonths, buildCashMonth, buildForecast, buildProjection, runwayFor } from '../src/finance/cash.js';
import { buildProfitability } from '../src/finance/profitability.js';
import { todayInSaoPaulo } from '../src/finance/sales.js';
import type { FinanceGoals, FinanceReportsRepository } from '../src/finance/reports.repository.js';
import { buildZip, crc32, zipNames } from '../src/finance/zip.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

test('caixa do mês: por conta e consolidado; transferência some no consolidado', () => {
  const { accounts, consolidated } = buildCashMonth(
    [
      { id: 1, name: 'Mercado Pago', is_active: true, opening_date: '2026-11-07', opening: 1000 },
      { id: 2, name: 'InfinitePay', is_active: true, opening_date: '2026-11-07', opening: 0 },
      { id: 3, name: 'Futura', is_active: true, opening_date: '2026-12-10', opening: null },
    ],
    [
      { account_id: 2, kind: 'sales', amount: 500 },
      { account_id: 2, kind: 'transfer_out', amount: 400 },
      { account_id: 1, kind: 'transfer_in', amount: 400 },
      { account_id: 1, kind: 'expenses', amount: 300 },
      { account_id: 1, kind: 'purchases', amount: 200 },
    ],
  );
  assert.deepEqual(accounts.map((item) => [item.name, item.closing]), [['Mercado Pago', 900], ['InfinitePay', 100]]);
  assert.equal(consolidated.opening, 1000);
  assert.equal(consolidated.total_in, 500);
  assert.equal(consolidated.total_out, 500);
  assert.equal(consolidated.closing, 1000);
  assert.equal(consolidated.flows.transfer_in, 0);
});

test('91 dias: despesa vencida cai hoje, fiado vencido fica fora, menor saldo e falta até o mínimo', () => {
  const forecast = buildForecast(
    1000,
    '2026-11-07',
    [
      { date: '2026-11-01', type: 'out', amount: 300, label: 'Aluguel vencido' },
      { date: '2026-11-20', type: 'out', amount: 900, label: 'Fornecedor' },
      { date: '2026-11-25', type: 'in', amount: 500, label: 'Fiado' },
      { date: '2027-06-01', type: 'out', amount: 9999, label: 'Fora do horizonte' },
    ],
    500,
  );
  assert.equal(forecast.days.length, 91);
  assert.equal(forecast.days[0].balance, 700);
  assert.equal(forecast.min_balance, -200);
  assert.equal(forecast.min_date, '2026-11-20');
  assert.equal(forecast.negative_on, '2026-11-20');
  assert.equal(forecast.below_min_on, '2026-11-20');
  assert.equal(forecast.shortfall, 700);
  assert.equal(forecast.end_balance, 300);
});

test('runway: caixa ÷ saída líquida média de 3 meses; sem saída líquida não se aplica', () => {
  const history = [
    { month: '2026-08', inflow: 1000, outflow: 4000 },
    { month: '2026-09', inflow: 1000, outflow: 3000 },
    { month: '2026-10', inflow: 2000, outflow: 3000 },
    { month: '2026-11', inflow: 0, outflow: 99_999 },
  ];
  assert.deepEqual(runwayFor(12_000, history, '2026-11'), { avg_net_outflow: 2000, months: 6, base_months: ['2026-08', '2026-09', '2026-10'] });
  assert.equal(runwayFor(12_000, [{ month: '2026-10', inflow: 5000, outflow: 1000 }], '2026-11').months, null);
});

test('projeção: cenário muda a receita; despesas lançadas e retiradas entram no caixa', () => {
  const base = { gross_revenue: 10_000, deductions_ratio: 0.05, taxes_ratio: 0.06, cmv_ratio: 0.4, variable_ratio: 0.04 };
  const months = [
    { month: '2026-12', expenses: 2000, withdrawals: 1000 },
    { month: '2027-01', expenses: 2000, withdrawals: 0 },
  ];
  const flat = buildProjection(base, months, 0, 5000);
  assert.equal(flat[0].revenue, 10_000);
  assert.equal(flat[0].result, 10_000 - 500 - 600 - 4000 - 400 - 2000);
  assert.equal(flat[0].cash, 5000 + 2500 - 1000);
  const growth = buildProjection(base, months, 10, 5000);
  assert.equal(growth[1].revenue, 12_100);
});

test('rentabilidade: soma da receita por produto = receita bruta da DRE no período', () => {
  const orders = [
    { sale_order_id: 1, month: '2026-10', sold_on: '2026-10-05', client_name: 'Ana', payment_type: 'pix', gross: 1100, discount: 100, refunded: false, label_cost: 30 },
    { sale_order_id: 2, month: '2026-10', sold_on: '2026-10-06', client_name: 'Bia', payment_type: 'credit_card', gross: 500, discount: 0, refunded: true, label_cost: 0 },
    { sale_order_id: 3, month: '2026-10', sold_on: '2026-10-07', client_name: 'Caio', payment_type: 'fiado', gross: 200, discount: 0, refunded: false, label_cost: 0 },
  ];
  const items = [
    { sale_order_id: 1, product_id: 10, product_name: 'Whey', brand_name: 'X', quantity: 2, value: 800, cmv: 300 },
    { sale_order_id: 1, product_id: 11, product_name: 'Creatina', brand_name: 'Y', quantity: 1, value: 200, cmv: 50 },
    { sale_order_id: 2, product_id: 10, product_name: 'Whey', brand_name: 'X', quantity: 1, value: 500, cmv: 150 },
  ];
  const result = buildProfitability(orders, items, { '2026-10': 0.06 });
  const dre = buildIncomeStatement(
    [{ month: '2026-10', gross_revenue: 1800, refunds: 500, discounts: 100, cmv: 350 } as IncomeMonthRaw],
    [{ month: '2026-10', rate_pct: 6 }],
  );
  const byProduct = result.products.reduce((sum, line) => sum + line.revenue, 0);
  assert.equal(Math.round(byProduct * 100) / 100, dre.totals.gross_revenue);
  assert.equal(result.totals.revenue, 1800);
  assert.equal(result.totals.taxes, dre.totals.taxes);
  // Whey: 80% do pedido 1 (880 de receita, 80 de desconto) + pedido 2 estornado.
  const whey = result.products.find((line) => line.key === '10')!;
  assert.equal(whey.revenue, 880 + 500);
  assert.equal(whey.refunds, 500);
  assert.equal(whey.cmv, 300);
  assert.ok(result.products.some((line) => line.label === 'Pedido sem itens'));
  assert.deepEqual(result.payments.map((line) => line.key).sort(), ['Cartão', 'Fiado', 'Pix']);
  const order1 = result.orders.find((line) => line.key === '1')!;
  assert.equal(order1.result, Math.round((order1.contribution - 30) * 100) / 100);
  assert.deepEqual(order1.products, [
    { label: 'Whey', brand: 'X', quantity: 2, value: 800, cmv: 300 },
    { label: 'Creatina', brand: 'Y', quantity: 1, value: 200, cmv: 50 },
  ]);
  // Custo unitário só conta o que foi vendido (o Whey estornado não tem CMV).
  assert.equal(whey.brand, 'X');
  assert.equal(whey.unit_cost, 150);
  assert.deepEqual(result.brands.find((line) => line.key === 'X')!.products, [{ label: 'Whey', quantity: 3 }]);
});

test('ZIP: arquivo válido com os comprovantes e nomes únicos', () => {
  assert.equal(crc32(Buffer.from('hello')), 0x3610a686);
  const names = zipNames([
    { prefix: 'despesa-1-', file_name: 'nota.pdf' },
    { prefix: 'despesa-1-', file_name: 'nota.pdf' },
    { prefix: 'despesa-2-', file_name: 'a/b.png' },
  ]);
  assert.deepEqual(names, ['despesa-1-nota.pdf', 'despesa-1-nota (2).pdf', 'despesa-2-a_b.png']);
  const zip = buildZip(names.map((name, index) => ({ name, content: Buffer.from(`arquivo ${index}`) })));
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  writeFileSync(join(dir, 'x.zip'), zip);
  const listing = execFileSync('unzip', ['-t', join(dir, 'x.zip')]).toString();
  assert.match(listing, /No errors detected/);
});

// ── Rotas ─────────────────────────────────────────────────────────────────────

function makeReportsRepo(goals: Partial<FinanceGoals> = {}) {
  const saved: unknown[] = [];
  const repo = {
    cashAccounts: async () => [{ id: 1, name: 'Mercado Pago', is_active: true, opening_date: '2026-11-01', opening: 1000 }],
    cashFlows: async () => [],
    cashHistory: async () => [],
    balanceOn: async () => 1000,
    openReceivables: async () => [],
    openExpenses: async () => [{ id: 1, description: 'Fornecedor', category: 'administrative', due_date: '2026-11-20', remaining: 1500, is_estimate: false }],
    futureExpenses: async () => [],
    goals: async () => ({ gross_margin_min: null, ebitda_margin_min: null, cash_min: null, runway_min_months: null, cac_max: null, mer_min: null, ...goals }),
    saveGoals: async (value: FinanceGoals) => {
      saved.push(value);
    },
    projectionSettings: async () => ({ pessimistic_pct: -5, base_pct: 0, optimistic_pct: 5 }),
    saveProjectionSettings: async (value: unknown) => {
      saved.push(value);
    },
    profitabilityRows: async () => ({ orders: [], items: [] }),
    exportRevenues: async () => [],
    exportExpenses: async () => [],
    exportAttachments: async () => [],
  } satisfies FinanceReportsRepository;
  return { repo, saved };
}

async function setup(goals: Partial<FinanceGoals> = {}) {
  const reports = makeReportsRepo(goals);
  const dashboard = makeDashboardRepo().repo;
  dashboard.incomeStatement = async () =>
    buildIncomeStatement(
      // Último mês fechado de verdade: o alerta de resultado olha o mês anterior ao de hoje.
      [{ month: addMonths(todayInSaoPaulo(new Date()).slice(0, 7), -1), gross_revenue: 10_000, refunds: 0, discounts: 0, cmv: 7_000, cmv_extra: 0, label_costs: 0, partner_payments: 0, exp_marketing: 0, exp_commercial: 0, exp_operational: 0, exp_administrative: 0, exp_taxes: 0, exp_financial: 0, exp_variable: 0, exp_fixed: 0, exp_acquisition: 0, orders: 10, new_clients: 0 }],
      [],
    );
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: dashboard,
    financeReportsRepo: reports.repo,
  });
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url: `/website/finance/${url}`, headers: AUTH_HEADERS, payload });
  return { app, post, saved: reports.saved };
}

test('meta em branco não gera alerta; meta preenchida gera', async () => {
  const blank = await setup();
  assert.deepEqual((await blank.post('get_result_alerts')).json().alerts, []);
  // Caixa negativo não depende de meta; mínimo e runway, sim.
  const blankCash = (await blank.post('get_cash_alerts')).json().alerts as Array<{ label: string }>;
  assert.deepEqual(blankCash.map((alert) => alert.label), ['Caixa fica negativo']);
  await blank.app.close();

  // Margem bruta do mês fechado = 30%; saldo 1.000 com saída de 1.500 → negativo em 20/11.
  const filled = await setup({ gross_margin_min: 40, cash_min: 800 });
  const result = (await filled.post('get_result_alerts')).json().alerts;
  assert.equal(result.length, 1);
  assert.match(result[0].label, /Margem bruta/);
  const cash = (await filled.post('get_cash_alerts')).json().alerts as Array<{ label: string }>;
  assert.deepEqual(cash.map((alert) => alert.label), ['Caixa fica negativo']);
  await filled.app.close();
});

test('cenários: pessimista ≤ base ≤ otimista', async () => {
  const { app, post, saved } = await setup();
  assert.equal((await post('save_projection_settings', { pessimistic_pct: 5, base_pct: 0, optimistic_pct: 10 })).statusCode, 400);
  assert.equal((await post('save_projection_settings', { pessimistic_pct: -5, base_pct: 2, optimistic_pct: 10 })).statusCode, 200);
  assert.deepEqual(saved[0], { pessimistic_pct: -5, base_pct: 2, optimistic_pct: 10 });
  await app.close();
});

test('metas: campos em branco viram null', async () => {
  const { app, post, saved } = await setup();
  assert.equal((await post('save_finance_goals', { gross_margin_min: 35, cash_min: null })).statusCode, 200);
  assert.deepEqual(saved[0], { gross_margin_min: 35, ebitda_margin_min: null, cash_min: null, runway_min_months: null, cac_max: null, mer_min: null });
  await app.close();
});
