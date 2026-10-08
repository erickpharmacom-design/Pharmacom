import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { CatalogRepository } from '../src/catalog/catalog.repository.js';
import type { InventoryRepository } from '../src/inventory/inventory.repository.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN, SESSION } from './helpers.js';

const MOVEMENTS = { period: { start_date: '2026-10-01', end_date: '2026-10-08' }, movements: [{ id: 1 }] };
const ROW = { id: 10, product_id: 5, movement_type_id: 4, quantity: 3 };

function makeInventoryRepo(overrides: Partial<InventoryRepository> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const track =
    (name: string, value: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, args]);
      return value;
    };
  const repo: InventoryRepository = {
    getMovements: track('getMovements', MOVEMENTS),
    createMovement: track('createMovement', ROW),
    ...overrides,
  };
  return { repo, calls };
}

async function appWith(inventory = makeInventoryRepo(), catalogRepo?: CatalogRepository) {
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    inventoryRepo: inventory.repo,
    catalogRepo,
  });
  return { app, calls: inventory.calls };
}

const post = (route: string, payload: unknown = {}, headers: Record<string, string> = AUTH_HEADERS) => ({
  method: 'POST' as const,
  url: `/website/inventory/${route}`,
  headers,
  payload: payload as object,
});

const MOVEMENT = {
  product_id: 5,
  movement_type_id: 4,
  quantity: 3,
  unit_cost: 12.5,
  reference_type: 'manual_adjustment_in',
  reference_id: null,
  notes: ' conferência ',
  moved_at: '2026-10-08T12:00:00.000Z',
};

test('rotas de estoque exigem client_id e sessão', async () => {
  const { app, calls } = await appWith();
  const period = { start_date: '2026-10-01', end_date: '2026-10-08' };
  assert.equal((await app.inject(post('get_stock_movements', period, { ...AUTH_HEADERS, client_id: 'x' }))).statusCode, 403);
  assert.equal((await app.inject(post('get_stock_movements', period, HEADERS))).statusCode, 401);
  assert.equal((await app.inject(post('create_stock_movement', MOVEMENT, HEADERS))).statusCode, 401);
  assert.deepEqual(calls, []);
  await app.close();
});

test('get_stock_movements devolve o JSON da função para o período', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('get_stock_movements', { start_date: '2026-10-01', end_date: '2026-10-08' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), MOVEMENTS);
  assert.deepEqual(calls, [['getMovements', ['2026-10-01', '2026-10-08']]]);
  await app.close();
});

test('get_stock_movements recusa período ausente ou fora do formato', async () => {
  const { app, calls } = await appWith();
  assert.equal((await app.inject(post('get_stock_movements', { start_date: null, end_date: null }))).statusCode, 400);
  assert.equal((await app.inject(post('get_stock_movements', { start_date: "2026-10-01'", end_date: '2026-10-08' }))).statusCode, 400);
  assert.deepEqual(calls, []);
  await app.close();
});

test('create_stock_movement grava com o usuário da sessão, não o do corpo', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('create_stock_movement', { ...MOVEMENT, user_id: 'outro-usuario' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Movimentação de estoque realizada com sucesso.', payload: [ROW] });
  assert.deepEqual(calls, [
    [
      'createMovement',
      [
        {
          productId: '5',
          movementTypeId: 4,
          quantity: 3,
          unitCost: 12.5,
          referenceType: 'manual_adjustment_in',
          referenceId: null,
          notes: 'conferência',
          movedAt: '2026-10-08T12:00:00.000Z',
          userId: SESSION.user_id,
        },
      ],
    ],
  ]);
  await app.close();
});

test('create_stock_movement valida quantidade, custo e ids', async () => {
  const { app, calls } = await appWith();
  for (const invalid of [
    { ...MOVEMENT, quantity: 0 },
    { ...MOVEMENT, unit_cost: -1 },
    { ...MOVEMENT, product_id: 'abc' },
    { ...MOVEMENT, movement_type_id: 0 },
    { product_id: 5, quantity: 3 },
  ]) {
    assert.equal((await app.inject(post('create_stock_movement', invalid))).statusCode, 400);
  }
  assert.deepEqual(calls, []);
  await app.close();
});

test('estoque insuficiente vira 400 com a mensagem do banco', async () => {
  const error = Object.assign(new Error('Estoque insuficiente. Atual: 2, tentando sair: 5'), { code: 'P0001' });
  const { app } = await appWith(makeInventoryRepo({ createMovement: async () => { throw error; } }));
  const res = await app.inject(post('create_stock_movement', { ...MOVEMENT, movement_type_id: 5, quantity: -5 }));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Estoque insuficiente. Atual: 2, tentando sair: 5' });
  await app.close();
});

test('produto inexistente vira 400 legível', async () => {
  const error = Object.assign(new Error('fk'), { code: '23503' });
  const { app } = await appWith(makeInventoryRepo({ createMovement: async () => { throw error; } }));
  const res = await app.inject(post('create_stock_movement', MOVEMENT));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Produto ou tipo de movimentação não encontrado.' });
  await app.close();
});

test('create_stock_movement limpa o cache da listagem de produtos', async () => {
  let listCalls = 0;
  const catalogRepo = {
    listProducts: async () => {
      listCalls += 1;
      return [];
    },
  } as unknown as CatalogRepository;
  const { app } = await appWith(makeInventoryRepo(), catalogRepo);
  const list = { method: 'POST' as const, url: '/website/catalog/list_products', headers: AUTH_HEADERS, payload: { p_limit: 100 } };
  await app.inject(list);
  await app.inject(list);
  await app.inject(post('create_stock_movement', MOVEMENT));
  await app.inject(list);
  assert.equal(listCalls, 2);
  await app.close();
});
