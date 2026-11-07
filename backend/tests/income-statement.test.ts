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
  cmv_extra: 0,
  label_costs: 400,
  partner_payments: 600,
  exp_marketing: 0,
  exp_commercial: 0,
  exp_operational: 0,
  exp_administrative: 0,
  exp_taxes: 0,
  exp_financial: 0,
  exp_variable: 0,
  exp_fixed: 0,
  exp_acquisition: 0,
  orders: 40,
  new_clients: 0,
};

test('DRE: imposto sobre a receita sem devoluções e descontos, depois CMV e despesas', () => {
  const { months, totals } = buildIncomeStatement([OCT], [{ month: '2026-10', rate_pct: 6 }]);
  const month = months[0];
  assert.equal(month.tax_source, 'month');
  assert.equal(month.taxes, 540);
  assert.equal(month.net_revenue, 8_460);
  assert.equal(month.gross_profit, 5_460);
  // Etiquetas em Operacional; parceiros em Marketing.
  assert.equal(month.operational, 400);
  assert.equal(month.marketing, 600);
  assert.equal(month.ebitda, 4_460);
  assert.equal(month.result, 4_460);
  assert.equal(totals.result, 4_460);
});

test('DRE completa: despesas por categoria, DAS lançado, perdas, EBITDA e resultado', () => {
  const raw: IncomeMonthRaw = {
    ...OCT,
    cmv_extra: 160,
    exp_marketing: 1_000,
    exp_commercial: 300,
    exp_operational: 200,
    exp_administrative: 2_000,
    exp_taxes: 700,
    exp_financial: 100,
    exp_variable: 1_500,
    exp_fixed: 2_100,
    exp_acquisition: 800,
    new_clients: 7,
  };
  const { months } = buildIncomeStatement([raw], [{ month: '2026-10', rate_pct: 6 }]);
  const month = months[0];
  // Mês com DAS lançado usa o lançado, não a alíquota.
  assert.equal(month.tax_source, 'das');
  assert.equal(month.taxes, 700);
  assert.equal(month.net_revenue, 8_300);
  assert.equal(month.gross_profit, 8_300 - 3_000 - 160);
  // Despesas da DRE batem com a soma por categoria (+ parceiros e etiquetas).
  assert.equal(month.marketing, 1_600);
  assert.equal(month.operational, 600);
  assert.equal(month.opex, 1_600 + 300 + 600 + 2_000);
  assert.equal(month.ebitda, 5_140 - 4_500);
  assert.equal(month.result, 640 - 100);
  assert.equal(month.ebitda_margin_pct, Math.round((640 / 8_300) * 10_000) / 100);
  // Contribuição = (8.300 − 3.000 − 160 − (1.500 + 400 + 600)) ÷ 10.000 = 26,4%.
  assert.equal(month.contribution_margin_pct, 26.4);
  assert.equal(month.break_even, Math.round((2_100 / 0.264) * 100) / 100);
  assert.equal(month.mer, 6.25);
  // CAC = (800 + 600 de parceiros) ÷ 7.
  assert.equal(month.cac, 200);
});

test('indicador sem base mostra vazio, nunca 0', () => {
  const { months } = buildIncomeStatement([{ ...OCT, gross_revenue: 0, refunds: 0, discounts: 0, cmv: 0, label_costs: 0, partner_payments: 0, orders: 0 }], []);
  const month = months[0];
  assert.equal(month.gross_margin_pct, null);
  assert.equal(month.contribution_margin_pct, null);
  assert.equal(month.break_even, null);
  assert.equal(month.mer, null);
  assert.equal(month.cac, null);
  assert.equal(month.avg_ticket, null);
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
