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
  {
    name: 'athleteAcquisitionSales',
    run: (repo) => repo.athleteAcquisitionSales(null),
    sql: "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_athlete_acquisition_sales($1) t",
    params: [null],
  },
  {
    name: 'clientSaleOrders',
    run: (repo) => repo.clientSaleOrders('11981430000'),
    sql: "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_client_sale_orders($1) t",
    params: ['11981430000'],
  },
  {
    name: 'salePartnerLinkContext',
    run: (repo) => repo.salePartnerLinkContext('42'),
    sql: 'select contacts.get_sale_partner_link_context($1) as result',
    params: ['42'],
  },
  {
    name: 'linkSaleToPartnerManual',
    run: (repo) =>
      repo.linkSaleToPartnerManual({
        saleOrderId: '42',
        partnerId: '7',
        notes: '',
        override: true,
        overrideReason: 'cliente confirmou',
      }),
    sql: 'select contacts.link_sale_to_partner_manual($1, $2, $3, $4, $5) as result',
    params: ['42', '7', '', true, 'cliente confirmou'],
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

test('toggleLabelPrinted devolve a nova data de impressão', async () => {
  const db = fakeDb(() => [{ result: new Date('2026-10-08T15:00:00Z') }]);
  const result = await createPgDashboardRepository(db as never).toggleLabelPrinted(42);
  assert.equal(db.calls[0].sql, 'select orders.toggle_label_printed($1::bigint) as result');
  assert.deepEqual(db.calls[0].params, [42]);
  assert.deepEqual(result, { found: true, labelPrintedAt: '2026-10-08T15:00:00.000Z' });
});

test('toggleLabelPrinted devolve null quando a etiqueta foi desmarcada', async () => {
  const db = fakeDb(() => [{ result: null }]);
  assert.deepEqual(await createPgDashboardRepository(db as never).toggleLabelPrinted(42), {
    found: true,
    labelPrintedAt: null,
  });
});

test('toggleLabelPrinted sinaliza pedido sem rastreio (P0001)', async () => {
  const db = fakeDb(() => Object.assign(new Error('Tracking não encontrado para sale_order_id 42'), { code: 'P0001' }));
  assert.deepEqual(await createPgDashboardRepository(db as never).toggleLabelPrinted(42), {
    found: false,
    labelPrintedAt: null,
  });
});

test('toggleLabelPrinted propaga erros de infraestrutura', async () => {
  const db = fakeDb(() => Object.assign(new Error('connection terminated'), { code: '08006' }));
  await assert.rejects(createPgDashboardRepository(db as never).toggleLabelPrinted(42), /connection terminated/);
});

test('melhorEnvioOrderId usa a função existente e devolve o id', async () => {
  const db = fakeDb(() => [{ melhor_envio_order_id: 'me-uuid' }]);
  const id = await createPgDashboardRepository(db as never).melhorEnvioOrderId(42);
  assert.equal(db.calls[0].sql, 'select melhor_envio_order_id from orders.get_melhor_envio_order_id_by_sale_order_id($1::bigint)');
  assert.deepEqual(db.calls[0].params, [42]);
  assert.equal(id, 'me-uuid');
});

test('melhorEnvioOrderId devolve null quando o pedido não tem envio', async () => {
  const db = fakeDb(() => []);
  assert.equal(await createPgDashboardRepository(db as never).melhorEnvioOrderId(42), null);
});
