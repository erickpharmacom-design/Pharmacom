import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { ShippingRates } from '../src/shipping/shipping-rates.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN, SESSION } from './helpers.js';

function setup(overrides: Partial<ShippingRates> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const track = <T>(name: string, result: T) => async (...args: unknown[]) => (calls.push([name, args]), result);
  const shippingRates: ShippingRates = {
    listStates: track('listStates', [{ uf: 'MG', shippingValue: 40, cities: 853, customCities: 1 }]),
    listCities: track('listCities', [{ city: 'Uberlândia', shippingValue: 35, custom: true }]),
    saveState: track('saveState', { updatedCities: 852 }),
    saveCity: track('saveCity', true),
    rateFor: track('rateFor', { shippingValue: 35, source: 'city' as const }),
    ...overrides,
  };
  const app = buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    operations: { rpc: (async () => []) as never, queue: { enqueue: async () => '1' } as never, metaCatalogId: 'c', broadcast: null, shippingRates },
  });
  return { app, calls };
}

const post = async (app: ReturnType<typeof setup>['app'], url: string, payload: unknown = {}, headers = AUTH_HEADERS) =>
  (await app).inject({ method: 'POST', url: `/website${url}`, headers, payload: payload as object });

test('frete por estado e cidade exige login', async () => {
  const { app, calls } = setup();
  assert.equal((await post(app, '/shipping/get_shipping_rates', {}, HEADERS)).statusCode, 401);
  assert.equal((await post(app, '/shipping/save_state_rate', { uf: 'MG', shipping_value: 45 }, HEADERS)).statusCode, 401);
  assert.equal(calls.length, 0);
});

test('lista estados e cidades', async () => {
  const { app, calls } = setup();
  const states = await post(app, '/shipping/get_shipping_rates');
  assert.deepEqual(states.json(), { success: true, states: [{ uf: 'MG', shippingValue: 40, cities: 853, customCities: 1 }] });
  const cities = await post(app, '/shipping/get_city_rates', { uf: 'MG' });
  assert.equal(cities.statusCode, 200);
  assert.deepEqual(calls.at(-1), ['listCities', ['MG']]);
});

test('salva o valor do estado com o usuário da sessão', async () => {
  const { app, calls } = setup();
  const response = await post(app, '/shipping/save_state_rate', { uf: 'MG', shipping_value: 45.5 });
  assert.deepEqual(response.json(), { success: true, updated_cities: 852 });
  assert.deepEqual(calls.at(-1), ['saveState', ['MG', 45.5, SESSION.user_id]]);
});

test('cidade: valor próprio, voltar ao do estado e cidade inexistente', async () => {
  const { app, calls } = setup();
  assert.equal((await post(app, '/shipping/save_city_rate', { uf: 'MG', city: 'Uberlândia', shipping_value: 35 })).statusCode, 200);
  assert.deepEqual(calls.at(-1), ['saveCity', ['MG', 'Uberlândia', 35]]);
  assert.equal((await post(app, '/shipping/save_city_rate', { uf: 'MG', city: 'Uberlândia', shipping_value: null })).statusCode, 200);
  assert.deepEqual(calls.at(-1), ['saveCity', ['MG', 'Uberlândia', null]]);
  const missing = setup({ saveCity: async () => false });
  assert.equal((await post(missing.app, '/shipping/save_city_rate', { uf: 'MG', city: 'Xyz', shipping_value: 10 })).statusCode, 404);
});

test('recusa estado inválido, valor negativo ou com mais de 2 casas', async () => {
  const { app, calls } = setup();
  assert.equal((await post(app, '/shipping/save_state_rate', { uf: 'XX', shipping_value: 10 })).statusCode, 400);
  assert.equal((await post(app, '/shipping/save_state_rate', { uf: 'MG', shipping_value: -1 })).statusCode, 400);
  assert.equal((await post(app, '/shipping/save_state_rate', { uf: 'MG', shipping_value: 10.123 })).statusCode, 400);
  assert.equal((await post(app, '/shipping/save_city_rate', { uf: 'MG', city: '', shipping_value: 10 })).statusCode, 400);
  assert.equal(calls.length, 0);
});

test('frete sugerido da venda manual', async () => {
  const { app } = setup();
  const response = await post(app, '/shipping/get_rate', { uf: 'MG', city: 'Uberlândia' });
  assert.deepEqual(response.json(), { success: true, shipping_value: 35, source: 'city' });
  const none = setup({ rateFor: async () => null });
  assert.deepEqual((await post(none.app, '/shipping/get_rate', { uf: 'MG' })).json(), { success: true, shipping_value: null, source: null });
});
