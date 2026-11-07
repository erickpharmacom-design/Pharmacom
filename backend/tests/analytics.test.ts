import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAbcCurve,
  buildCustomerSegments,
  buildPartnerResults,
  frequencyScore,
  recencyScore,
  rfmSegment,
  type CustomerRow,
  type PartnerResultRow,
} from '../src/dashboard/analytics.js';
import { AUTH_HEADERS, makeApp, makeDashboardRepo, makeRepo } from './helpers.js';

const partner = (overrides: Partial<PartnerResultRow>): PartnerResultRow => ({
  partner_id: 1,
  name: 'Ana',
  profile_type: 'athlete',
  is_active: true,
  revenue: 0,
  sales: 0,
  cmv: 0,
  cost_cash: 0,
  cost_products: 0,
  new_clients: 0,
  ...overrides,
});

test('resultado do parceiro: receita − CMV − custo, retorno sobre o custo e CAC', () => {
  const { partners, totals, by_type } = buildPartnerResults([
    partner({ partner_id: 1, revenue: 10_000, cmv: 4_000, cost_cash: 1_000, cost_products: 1_000, new_clients: 4 }),
    partner({ partner_id: 2, name: 'Site', profile_type: 'site', revenue: 3_000, cmv: 1_000 }),
  ]);
  const ana = partners.find((row) => row.partner_id === 1)!;
  assert.equal(ana.cost, 2_000);
  assert.equal(ana.result, 4_000);
  assert.equal(ana.return_pct, 200);
  assert.equal(ana.cac, 500);
  assert.equal(totals.result, 6_000);
  assert.equal(totals.cac, 500);
  assert.deepEqual(by_type.map((row) => [row.profile_type, row.partners, row.result]), [['athlete', 1, 4_000], ['site', 1, 2_000]]);
});

test('parceiro sem custo: retorno e CAC vazios (não infinito)', () => {
  const [site] = buildPartnerResults([partner({ revenue: 3_000, cmv: 1_000, new_clients: 2 })]).partners;
  assert.equal(site.return_pct, null);
  assert.equal(site.cac, null);
});

test('parceiro com custo e sem cliente novo: retorno negativo, CAC vazio', () => {
  const [row] = buildPartnerResults([partner({ cost_cash: 500 })]).partners;
  assert.equal(row.result, -500);
  assert.equal(row.return_pct, -100);
  assert.equal(row.cac, null);
});

test('notas de recência e frequência', () => {
  assert.deepEqual([0, 30, 31, 60, 90, 180, 181].map(recencyScore), [5, 5, 4, 4, 3, 2, 1]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(frequencyScore), [1, 2, 3, 4, 4, 5, 5]);
});

test('segmentos: novo, promissor, fiel até 60 dias; em risco até 180; perdido depois', () => {
  assert.equal(rfmSegment(10, 1), 'new');
  assert.equal(rfmSegment(60, 2), 'promising');
  assert.equal(rfmSegment(45, 5), 'loyal');
  assert.equal(rfmSegment(61, 9), 'at_risk');
  assert.equal(rfmSegment(180, 1), 'at_risk');
  assert.equal(rfmSegment(181, 9), 'lost');
});

const customer = (id: number, days: number, orders: number, revenue: number): CustomerRow => ({
  client_id: id,
  name: `Cliente ${id}`,
  phone: null,
  orders,
  revenue,
  profit: revenue / 2,
  first_purchase: '2026-01-01',
  last_purchase: '2026-11-01',
  days_since_last: days,
});

test('todo cliente com compra tem um segmento; em risco ordenado por quem mais gastou', () => {
  const rows = [
    customer(1, 5, 1, 100),
    customer(2, 20, 2, 200),
    customer(3, 30, 4, 900),
    customer(4, 100, 3, 300),
    customer(5, 120, 1, 800),
    customer(6, 400, 2, 50),
  ];
  const result = buildCustomerSegments(rows);
  assert.equal(result.segments.reduce((sum, row) => sum + row.clients, 0), rows.length);
  assert.deepEqual(result.segments.map((row) => [row.segment, row.clients]), [
    ['loyal', 1],
    ['promising', 1],
    ['new', 1],
    ['at_risk', 2],
    ['lost', 1],
  ]);
  assert.deepEqual(result.at_risk.map((row) => row.client_id), [5, 4]);
  // Notas de valor por quintil: 900 (maior) fica com 5, 800 com 4.
  assert.equal(result.at_risk[0].m, 4);
  assert.equal(result.at_risk[1].r, 2);
  assert.equal(result.at_risk[1].f, 3);
});

test('curva ABC: A até 80% acumulado, B até 95%, C o resto', () => {
  const rows = [
    { product_id: 1, name: 'P1', brand: null, units: 1, revenue: 700 },
    { product_id: 2, name: 'P2', brand: null, units: 1, revenue: 150 },
    { product_id: 3, name: 'P3', brand: null, units: 1, revenue: 100 },
    { product_id: 4, name: 'P4', brand: null, units: 1, revenue: 50 },
    { product_id: 5, name: 'P5', brand: null, units: 1, revenue: 0 },
  ];
  const curve = buildAbcCurve(rows, '2026-08-10', '2026-11-07');
  assert.deepEqual(curve.products.map((row) => [row.product_id, row.abc]), [[1, 'A'], [2, 'A'], [3, 'B'], [4, 'C']]);
  assert.equal(curve.products[1].cumulative_pct, 85);
  assert.deepEqual(curve.classes.map((row) => [row.abc, row.products, row.share_pct]), [['A', 2, 85], ['B', 1, 10], ['C', 1, 5]]);
});

test('curva ABC sem vendas fica vazia', () => {
  const curve = buildAbcCurve([], '2026-08-10', '2026-11-07');
  assert.equal(curve.products.length, 0);
  assert.equal(curve.revenue, 0);
});

test('rotas de análise respondem e a curva ABC usa os últimos 90 dias', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const partners = await app.inject({
    method: 'POST',
    url: '/website/dashboard/get_partner_results',
    headers: AUTH_HEADERS,
    payload: { start_date: '2026-11-01', end_date: '2026-11-07' },
  });
  assert.equal(partners.statusCode, 200);
  assert.deepEqual(partners.json().partners, []);

  const segments = await app.inject({ method: 'POST', url: '/website/dashboard/get_customer_segments', headers: AUTH_HEADERS, payload: {} });
  assert.equal(segments.statusCode, 200);
  assert.equal(segments.json().segments.length, 5);

  const abc = await app.inject({ method: 'POST', url: '/website/dashboard/get_abc_curve', headers: AUTH_HEADERS, payload: {} });
  assert.equal(abc.statusCode, 200);
  const [, [range]] = dashboard.calls.find(([name]) => name === 'abcProductRows')! as [string, [{ startDate: string; endDate: string }]];
  const days = (Date.parse(range.endDate) - Date.parse(range.startDate)) / 86_400_000 + 1;
  assert.equal(days, 90);
  await app.close();
});

test('get_partner_results exige o período', async () => {
  const app = await makeApp(makeRepo(), undefined, makeDashboardRepo().repo);
  const res = await app.inject({ method: 'POST', url: '/website/dashboard/get_partner_results', headers: AUTH_HEADERS, payload: {} });
  assert.equal(res.statusCode, 400);
  await app.close();
});
