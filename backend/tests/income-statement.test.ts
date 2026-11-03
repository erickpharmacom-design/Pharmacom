import assert from 'node:assert/strict';
import test from 'node:test';
import { buildIncomeStatement, rateForMonth, type IncomeMonthRaw } from '../src/dashboard/income-statement.js';
import { AUTH_HEADERS, makeApp, makeDashboardRepo, makeRepo } from './helpers.js';

const OCT: IncomeMonthRaw = {
  month: '2026-10',
  gross_revenue: 10_000,
  refunds: 500,
  discounts: 500,
  cmv: 3_000,
  label_costs: 400,
  partner_payments: 600,
};

test('DRE: imposto sobre a receita sem devoluções e descontos, depois CMV e despesas', () => {
  const { months, totals } = buildIncomeStatement([OCT], [{ month: '2026-10', rate_pct: 6 }]);
  assert.deepEqual(months[0], {
    month: '2026-10',
    tax_rate_pct: 6,
    tax_rate_source: 'month',
    gross_revenue: 10_000,
    taxes: 540,
    refunds: 500,
    discounts: 500,
    net_revenue: 8_460,
    cmv: 3_000,
    gross_profit: 5_460,
    label_costs: 400,
    partner_payments: 600,
    operating_expenses: 1_000,
    operating_result: 4_460,
  });
  assert.equal(totals.operating_result, 4_460);
});

test('mês sem alíquota usa a do último mês informado; sem nenhuma, imposto zero', () => {
  const rates = [{ month: '2026-08', rate_pct: 6 }, { month: '2026-09', rate_pct: 7.5 }];
  assert.deepEqual(rateForMonth('2026-10', rates), { rate: 7.5, source: 'previous' });
  assert.deepEqual(rateForMonth('2026-07', rates), { rate: null, source: 'missing' });

  const { months } = buildIncomeStatement([OCT], []);
  assert.equal(months[0].taxes, 0);
  assert.equal(months[0].tax_rate_source, 'missing');
});

test('totais somam os meses, cada um com a sua alíquota', () => {
  const nov = { ...OCT, month: '2026-11' };
  const { months, totals } = buildIncomeStatement([nov, OCT], [{ month: '2026-10', rate_pct: 6 }, { month: '2026-11', rate_pct: 10 }]);
  assert.deepEqual(months.map((month) => month.month), ['2026-10', '2026-11']);
  assert.equal(totals.taxes, 540 + 900);
  assert.equal(totals.gross_revenue, 20_000);
});

test('salvar alíquota grava o mês e devolve a lista', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const res = await app.inject({
    method: 'POST',
    url: '/website/dashboard/save_tax_rate',
    headers: AUTH_HEADERS,
    payload: { month: '2026-10', rate_pct: 6.456 },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, items: [{ month: '2026-10', rate_pct: 6 }] });
  assert.equal(dashboard.calls[0][0], 'saveTaxRate');
  assert.deepEqual((dashboard.calls[0][1] as unknown[])[0], { month: '2026-10', rate_pct: 6.46 });
  await app.close();
});

test('salvar alíquota recusa mês ou percentual inválidos', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  for (const payload of [{ month: '2026-13', rate_pct: 6 }, { month: '2026-10', rate_pct: 101 }, { month: '2026-10' }]) {
    const res = await app.inject({ method: 'POST', url: '/website/dashboard/save_tax_rate', headers: AUTH_HEADERS, payload });
    assert.equal(res.statusCode, 400);
  }
  assert.deepEqual(dashboard.calls, []);
  await app.close();
});
