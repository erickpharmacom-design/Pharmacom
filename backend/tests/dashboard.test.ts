import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeApp, makeDashboardRepo, makeRepo, ORIGIN, SESSION } from './helpers.js';

const PERIOD = { start_date: '2026-10-01', end_date: '2026-10-08' };

const routes: Array<{ url: string; payload: Record<string, unknown>; call: [string, unknown[]]; body: unknown }> = [
  {
    url: '/website/orders/get_scoreboard',
    payload: { reference_date: '2026-10-08' },
    call: ['scoreboard', ['2026-10-08']],
    body: { reference: { date: '2026-10-08' } },
  },
  {
    url: '/website/dashboard/get_crm_indicators',
    payload: PERIOD,
    call: ['crmIndicators', [{ startDate: '2026-10-01', endDate: '2026-10-08' }]],
    body: { totals: {} },
  },
  {
    url: '/website/orders/get_sales',
    payload: { ...PERIOD, search: '  ana  ' },
    call: ['sales', [{ startDate: '2026-10-01', endDate: '2026-10-08', search: 'ana' }]],
    body: [{ id: 1, total_amount: 90 }],
  },
  {
    url: '/website/orders/get_orders_with_sellers',
    payload: PERIOD,
    call: ['ordersWithSellers', [{ startDate: '2026-10-01', endDate: '2026-10-08' }]],
    body: { orders: [] },
  },
  {
    url: '/website/reports/vendedores',
    payload: PERIOD,
    call: ['sellersReport', [{ startDate: '2026-10-01', endDate: '2026-10-08' }]],
    body: { sellers: [] },
  },
  {
    url: '/website/dashboard/get_top_products_stock',
    payload: PERIOD,
    call: ['topProductsStock', [{ startDate: '2026-10-01', endDate: '2026-10-08', limit: 15 }]],
    body: [{ product_id: 1, name: 'Produto A', units: 10 }],
  },
  {
    url: '/website/dashboard/get_income_statement',
    payload: PERIOD,
    call: ['incomeStatement', [{ startDate: '2026-10-01', endDate: '2026-10-08' }]],
    body: { months: [], totals: {} },
  },
  {
    url: '/website/dashboard/get_tax_rates',
    payload: {},
    call: ['taxRates', []],
    body: { items: [{ month: '2026-10', rate_pct: 6 }] },
  },
  {
    url: '/website/contacts/get_athletes_performance',
    payload: {},
    call: ['athletesPerformance', []],
    body: [{ athlete_id: 7 }],
  },
];

for (const { url, payload, call, body } of routes) {
  test(`${url} devolve o resultado da função com os parâmetros certos`, async () => {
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
    for (const headers of [HEADERS, { ...HEADERS, authorization: 'Bearer token-invalido' }]) {
      const res = await app.inject({ method: 'POST', url, headers, payload });
      assert.equal(res.statusCode, 401);
      assert.deepEqual(res.json(), { success: false, message: 'Sessão expirada. Faça login novamente.' });
    }
    assert.deepEqual(dashboard.calls, []);
    await app.close();
  });

  test(`${url} exige client_id`, async () => {
    const dashboard = makeDashboardRepo();
    const app = await makeApp(makeRepo(), undefined, dashboard.repo);
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { authorization: AUTH_HEADERS.authorization, 'content-type': 'application/json' },
      payload,
    });
    assert.equal(res.statusCode, 403);
    assert.deepEqual(dashboard.calls, []);
    await app.close();
  });
}

const SCOREBOARD = { method: 'POST' as const, url: '/website/orders/get_scoreboard', headers: AUTH_HEADERS, payload: { reference_date: '2026-10-08' } };

test('segunda chamada igual vem do cache', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  await app.inject(SCOREBOARD);
  await app.inject(SCOREBOARD);
  await app.inject({ ...SCOREBOARD, payload: { reference_date: '2026-10-07' } });
  assert.deepEqual(dashboard.calls.map(([, args]) => args[0]), ['2026-10-08', '2026-10-07']);
  await app.close();
});

test('Cache-Control: no-cache força nova consulta', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  await app.inject(SCOREBOARD);
  await app.inject({ ...SCOREBOARD, headers: { ...AUTH_HEADERS, 'cache-control': 'no-cache' } });
  assert.equal(dashboard.calls.length, 2);
  await app.close();
});

test('chamadas simultâneas iguais viram uma consulta', async () => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const dashboard = makeDashboardRepo({
    scoreboard: async () => { calls += 1; await gate; return { reference: {} }; },
  });
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const pending = Promise.all([app.inject(SCOREBOARD), app.inject(SCOREBOARD), app.inject(SCOREBOARD)]);
  setTimeout(release, 20);
  const responses = await pending;
  assert.deepEqual(responses.map((r) => r.statusCode), [200, 200, 200]);
  assert.equal(calls, 1);
  await app.close();
});

test('erro do banco vira 500 e não fica em cache', async () => {
  let calls = 0;
  const dashboard = makeDashboardRepo({
    scoreboard: async () => {
      calls += 1;
      if (calls === 1) throw new Error('db down');
      return { reference: {} };
    },
  });
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const failed = await app.inject(SCOREBOARD);
  assert.equal(failed.statusCode, 500);
  assert.deepEqual(failed.json(), { success: false, message: 'Erro interno. Tente novamente.' });
  assert.equal((await app.inject(SCOREBOARD)).statusCode, 200);
  assert.equal(calls, 2);
  await app.close();
});

test('datas inválidas viram 400 sem tocar no banco', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const invalid = [
    { url: '/website/orders/get_scoreboard', payload: {} },
    { url: '/website/orders/get_scoreboard', payload: { reference_date: '08/10/2026' } },
    { url: '/website/orders/get_sales', payload: { start_date: '2026-10-01' } },
    { url: '/website/orders/get_sales', payload: { ...PERIOD, search: 'x'.repeat(201) } },
    { url: '/website/dashboard/get_crm_indicators', payload: { start_date: 'ontem' } },
  ];
  for (const { url, payload } of invalid) {
    const res = await app.inject({ method: 'POST', url, headers: AUTH_HEADERS, payload });
    assert.equal(res.statusCode, 400, `${url} ${JSON.stringify(payload)}`);
    assert.deepEqual(res.json(), { success: false, message: 'Requisição inválida.' });
  }
  assert.deepEqual(dashboard.calls, []);
  await app.close();
});

test('indicadores sem período mandam null', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  await app.inject({ method: 'POST', url: '/website/dashboard/get_crm_indicators', headers: AUTH_HEADERS, payload: {} });
  assert.deepEqual(dashboard.calls, [['crmIndicators', [{ startDate: null, endDate: null }]]]);
  await app.close();
});

test('token revogado no logout deixa de valer na hora', async () => {
  let revoked = false;
  const repo = makeRepo({
    logout: async () => { revoked = true; return true; },
    validate: async (token) =>
      token === SESSION.access_token && !revoked ? { userId: SESSION.user_id, expiresAt: '2099-01-01T00:00:00.000Z' } : null,
  });
  const app = await makeApp(repo);
  assert.equal((await app.inject(SCOREBOARD)).statusCode, 200);
  await app.inject({ method: 'POST', url: '/website/users/logout', headers: { client_id: CLIENT_ID, authorization: AUTH_HEADERS.authorization } });
  assert.equal((await app.inject({ ...SCOREBOARD, payload: { reference_date: '2026-10-07' } })).statusCode, 401);
  await app.close();
});

test('preflight libera Cache-Control e fica em cache por 10 min', async () => {
  const app = await makeApp();
  const res = await app.inject({
    method: 'OPTIONS',
    url: '/website/orders/get_scoreboard',
    headers: {
      origin: ORIGIN,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,client_id,content-type,cache-control',
    },
  });
  assert.equal(res.statusCode, 204);
  assert.match(String(res.headers['access-control-allow-headers']), /Cache-Control/);
  assert.equal(res.headers['access-control-max-age'], '600');
  await app.close();
});

test('limita 120 leituras por minuto por usuário', async () => {
  const app = await makeApp();
  // A 1ª requisição põe a sessão no cache e conta pelo IP; as seguintes contam pelo usuário.
  await app.inject(SCOREBOARD);
  for (let i = 0; i < 120; i += 1) {
    assert.equal((await app.inject(SCOREBOARD)).statusCode, 200);
  }
  assert.equal((await app.inject(SCOREBOARD)).statusCode, 429);
  await app.close();
});
