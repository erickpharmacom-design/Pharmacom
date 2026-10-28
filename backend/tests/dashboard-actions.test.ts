import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTH_HEADERS, HEADERS, makeApp, makeDashboardRepo, makeRepo } from './helpers.js';

const routes: Array<{ url: string; payload: Record<string, unknown>; call: [string, unknown[]]; body: unknown }> = [
  {
    url: '/website/contacts/get_athlete_acquisition_sales',
    payload: {},
    call: ['athleteAcquisitionSales', [null]],
    body: [{ attribution_id: 1 }],
  },
  {
    url: '/website/contacts/get_client_sale_orders',
    payload: { p_client_phone: '+55 (11) 98143-0000' },
    call: ['clientSaleOrders', ['+55 (11) 98143-0000']],
    body: [{ sale_order_id: 9 }],
  },
  {
    url: '/website/contacts/get_sale_partner_link_context',
    payload: { p_sale_order_id: '42' },
    call: ['salePartnerLinkContext', ['42']],
    body: { sale_order_id: 42, linked: false },
  },
  {
    url: '/website/contacts/link_sale_to_partner_manual',
    payload: { p_sale_order_id: '42', p_partner_id: '7', p_notes: '', p_override: true, p_override_reason: 'confirmado' },
    call: [
      'linkSaleToPartnerManual',
      [{ saleOrderId: '42', partnerId: '7', notes: '', override: true, overrideReason: 'confirmado' }],
    ],
    body: { success: true, linked: true },
  },
  {
    url: '/website/orders/toggle_label_printed',
    payload: { sale_order_id: 42 },
    call: ['toggleLabelPrinted', [42]],
    body: { label_printed_at: '2026-10-08T15:00:00.000Z' },
  },
];

for (const { url, payload, call, body } of routes) {
  test(`${url} chama a função certa e devolve o formato esperado`, async () => {
    const dashboard = makeDashboardRepo();
    const app = await makeApp(makeRepo(), undefined, dashboard.repo);
    const res = await app.inject({ method: 'POST', url, headers: AUTH_HEADERS, payload });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), body);
    assert.deepEqual(dashboard.calls, [call]);
    await app.close();
  });

  test(`${url} exige login`, async () => {
    const dashboard = makeDashboardRepo();
    const app = await makeApp(makeRepo(), undefined, dashboard.repo);
    const res = await app.inject({ method: 'POST', url, headers: HEADERS, payload });
    assert.equal(res.statusCode, 401);
    assert.deepEqual(dashboard.calls, []);
    await app.close();
  });
}

test('vínculo sem override manda override=false e motivo null', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  await app.inject({
    method: 'POST',
    url: '/website/contacts/link_sale_to_partner_manual',
    headers: AUTH_HEADERS,
    payload: { p_sale_order_id: '42', p_partner_id: '7' },
  });
  assert.deepEqual(dashboard.calls, [
    ['linkSaleToPartnerManual', [{ saleOrderId: '42', partnerId: '7', notes: null, override: false, overrideReason: null }]],
  ]);
  await app.close();
});

test('entradas inválidas viram 400 sem tocar no banco', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const invalid = [
    { url: '/website/contacts/get_client_sale_orders', payload: {} },
    { url: '/website/contacts/get_client_sale_orders', payload: { p_client_phone: '1'.repeat(41) } },
    { url: '/website/contacts/get_sale_partner_link_context', payload: { p_sale_order_id: 'abc' } },
    { url: '/website/contacts/link_sale_to_partner_manual', payload: { p_sale_order_id: '42' } },
    { url: '/website/contacts/link_sale_to_partner_manual', payload: { p_sale_order_id: '42', p_partner_id: '7', p_override_reason: 'x'.repeat(501) } },
    { url: '/website/orders/toggle_label_printed', payload: { sale_order_id: 0 } },
    { url: '/website/orders/toggle_label_printed', payload: { sale_order_id: 'abc' } },
  ];
  for (const { url, payload } of invalid) {
    const res = await app.inject({ method: 'POST', url, headers: AUTH_HEADERS, payload });
    assert.equal(res.statusCode, 400, `${url} ${JSON.stringify(payload)}`);
    assert.deepEqual(res.json(), { success: false, message: 'Requisição inválida.' });
  }
  assert.deepEqual(dashboard.calls, []);
  await app.close();
});

test('pedido sem rastreio responde 404 com mensagem clara', async () => {
  const dashboard = makeDashboardRepo({ toggleLabelPrinted: async () => ({ found: false, labelPrintedAt: null }) });
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const res = await app.inject({
    method: 'POST',
    url: '/website/orders/toggle_label_printed',
    headers: AUTH_HEADERS,
    payload: { sale_order_id: 42 },
  });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { success: false, message: 'Rastreio não encontrado para este pedido.' });
  await app.close();
});

const SALES = {
  method: 'POST' as const,
  url: '/website/orders/get_sales',
  headers: AUTH_HEADERS,
  payload: { start_date: '2026-10-01', end_date: '2026-10-08' },
};

test('marcar etiqueta limpa o cache de pedidos', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  await app.inject(SALES);
  await app.inject({
    method: 'POST',
    url: '/website/orders/toggle_label_printed',
    headers: AUTH_HEADERS,
    payload: { sale_order_id: 42 },
  });
  await app.inject(SALES);
  assert.equal(dashboard.calls.filter(([name]) => name === 'sales').length, 2);
  await app.close();
});

test('vincular parceiro limpa o cache de desempenho de parceiros', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const performance = { method: 'POST' as const, url: '/website/contacts/get_athletes_performance', headers: AUTH_HEADERS, payload: {} };
  await app.inject(performance);
  await app.inject({
    method: 'POST',
    url: '/website/contacts/link_sale_to_partner_manual',
    headers: AUTH_HEADERS,
    payload: { p_sale_order_id: '42', p_partner_id: '7' },
  });
  await app.inject(performance);
  assert.equal(dashboard.calls.filter(([name]) => name === 'athletesPerformance').length, 2);
  await app.close();
});

test('vínculo recusado pelo banco não limpa o cache', async () => {
  const dashboard = makeDashboardRepo({
    linkSaleToPartnerManual: async () => ({ success: false, linked: false, reason: 'paid_sale_not_found' }),
  });
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const performance = { method: 'POST' as const, url: '/website/contacts/get_athletes_performance', headers: AUTH_HEADERS, payload: {} };
  await app.inject(performance);
  const res = await app.inject({
    method: 'POST',
    url: '/website/contacts/link_sale_to_partner_manual',
    headers: AUTH_HEADERS,
    payload: { p_sale_order_id: '42', p_partner_id: '7' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: false, linked: false, reason: 'paid_sale_not_found' });
  await app.inject(performance);
  assert.equal(dashboard.calls.filter(([name]) => name === 'athletesPerformance').length, 1);
  await app.close();
});

test('vincular parceiro limpa o cache de pedidos (a lista mostra o parceiro)', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const sales = { method: 'POST' as const, url: '/website/orders/get_sales', headers: AUTH_HEADERS, payload: { start_date: '2026-10-01', end_date: '2026-10-08' } };
  await app.inject(sales);
  await app.inject({
    method: 'POST',
    url: '/website/contacts/link_sale_to_partner_manual',
    headers: AUTH_HEADERS,
    payload: { p_sale_order_id: '42', p_partner_id: '7' },
  });
  await app.inject(sales);
  assert.equal(dashboard.calls.filter(([name]) => name === 'sales').length, 2);
  await app.close();
});

test('erro de regra do banco ao vincular vira 400 com a mensagem', async () => {
  const error = Object.assign(new Error('Venda já vinculada a outro parceiro'), { code: 'P0001' });
  const dashboard = makeDashboardRepo({ linkSaleToPartnerManual: async () => { throw error; } });
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const res = await app.inject({
    method: 'POST',
    url: '/website/contacts/link_sale_to_partner_manual',
    headers: AUTH_HEADERS,
    payload: { p_sale_order_id: '42', p_partner_id: '7' },
  });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Venda já vinculada a outro parceiro' });
  await app.close();
});
