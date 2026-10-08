import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgDashboardRepository } from '../src/dashboard/dashboard.repository.js';
import { fakeDb } from './fake-db.js';

const RANGE = { startDate: '2026-10-01', endDate: '2026-10-08' };

const cases: Array<{
  name: string;
  run: (repo: ReturnType<typeof createPgDashboardRepository>) => Promise<unknown>;
  sql: string;
  params: unknown[];
}> = [
  {
    name: 'scoreboard',
    run: (repo) => repo.scoreboard('2026-10-08'),
    sql: 'select orders."1get_sales_scoreboard"($1::date) as result',
    params: ['2026-10-08'],
  },
  {
    name: 'crmIndicators',
    run: (repo) => repo.crmIndicators(RANGE),
    sql: 'select orders."1get_crm_indicators"($1, $2) as result',
    params: ['2026-10-01', '2026-10-08'],
  },
  {
    name: 'sales',
    run: (repo) => repo.sales({ ...RANGE, search: 'ana' }),
    sql: "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from orders.get_sales_dashboard($1::date, $2::date, $3) t",
    params: ['2026-10-01', '2026-10-08', 'ana'],
  },
  {
    name: 'ordersWithSellers',
    run: (repo) => repo.ordersWithSellers(RANGE),
    sql: 'select orders.get_orders_with_sellers($1::date, $2::date) as result',
    params: ['2026-10-01', '2026-10-08'],
  },
  {
    name: 'sellersReport',
    run: (repo) => repo.sellersReport(RANGE),
    sql: 'select orders.get_paid_sales_by_seller($1, $2) as result',
    params: ['2026-10-01', '2026-10-08'],
  },
  {
    name: 'athletesPerformance',
    run: (repo) => repo.athletesPerformance(),
    sql: "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_athletes_performance() t",
    params: [],
  },
];

for (const { name, run, sql, params } of cases) {
  test(`${name} chama a função existente e devolve o resultado`, async () => {
    const db = fakeDb(() => [{ result: { marker: name } }]);
    const result = await run(createPgDashboardRepository(db as never));
    assert.equal(db.calls[0].sql, sql);
    assert.deepEqual(db.calls[0].params, params);
    assert.deepEqual(result, { marker: name });
  });
}

test('crmIndicators sem período manda null', async () => {
  const db = fakeDb(() => [{ result: {} }]);
  await createPgDashboardRepository(db as never).crmIndicators({ startDate: null, endDate: null });
  assert.deepEqual(db.calls[0].params, [null, null]);
});

test('sales sem busca manda null', async () => {
  const db = fakeDb(() => [{ result: [] }]);
  await createPgDashboardRepository(db as never).sales({ ...RANGE, search: null });
  assert.deepEqual(db.calls[0].params, ['2026-10-01', '2026-10-08', null]);
});

test('listas vazias viram array vazio', async () => {
  const db = fakeDb(() => []);
  const repo = createPgDashboardRepository(db as never);
  assert.deepEqual(await repo.sales({ ...RANGE, search: null }), []);
  assert.deepEqual(await repo.athletesPerformance(), []);
});
