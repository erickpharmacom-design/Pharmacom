import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { CatalogRepository } from '../src/catalog/catalog.repository.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN } from './helpers.js';

function makeCatalogRepo(overrides: Partial<CatalogRepository> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const track =
    (name: string, value: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, args]);
      return value;
    };
  const repo: CatalogRepository = {
    listProducts: track('listProducts', [{ id: 1, name: 'Dianabol' }]),
    searchProducts: track('searchProducts', [{ id: 2 }]),
    updateProduct: track('updateProduct', [{ id: 5 }]),
    softDeleteProduct: track('softDeleteProduct', { id: 5, is_deleted: true }),
    listActiveBrands: track('listActiveBrands', [{ id: 3, name: 'Landerlan' }]),
    deactivateBrand: track('deactivateBrand', { id: 3, is_active: false }),
    getProductGroups: track('getProductGroups', [{ id: 4, name: 'Orais' }]),
    createProductGroup: track('createProductGroup', { success: true, message: 'Grupo de produto criado com sucesso', product_group: { id: 9 } }),
    updateMinimumStock: track('updateMinimumStock', undefined) as CatalogRepository['updateMinimumStock'],
    getMetaProducts: track('getMetaProducts', [{ product_id: 1, title: 'Dianabol', stock: 3 }]),
    createBrand: track('createBrand', { id: 8, name: 'Landerlan' }),
    updateBrand: track('updateBrand', { id: 3, name: 'Landerlan' }),
    createProduct: track('createProduct', { id: 30, code: 'P30' }),
    registerManualSale: track('registerManualSale', { sale_order_id: 500, status: 'paid' }),
    ...overrides,
  };
  return { repo, calls };
}

async function appWith(catalog = makeCatalogRepo()) {
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    catalogRepo: catalog.repo,
  });
  return { app, calls: catalog.calls };
}

const post = (route: string, payload: unknown = {}, headers: Record<string, string> = AUTH_HEADERS) => ({
  method: 'POST' as const,
  url: `/website/catalog/${route}`,
  headers,
  payload: payload as object,
});

const PRODUCT = {
  id: 5, code: 'P5', name: 'Dianabol', supplier_id: 1, group_id: 4, cost_price: 10, sale_price: 30, margin_percent: 66.67,
  description: null, brand_id: 3, barcode: null, product_type: null, unit_type: null, is_service: false, minimum_stock: 2,
  notes: 'x', image_url: 'https://x/y.png', is_active: true, replenishment_interval_days: 30, replenishment_cadence_label: null,
  replenishment_reminder_lead_days: 5, replenishment_is_recurring: true, replenishment_notes: null,
};

test('list_products repassa filtros e paginação por offset', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('list_products', { p_search: '', p_group_id: null, p_supplier_id: null, p_is_active: null, p_limit: 120, p_offset: 240 }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), [{ id: 1, name: 'Dianabol' }]);
  assert.deepEqual(calls, [['listProducts', [{ search: null, groupId: null, supplierId: null, isActive: null, limit: 120, offset: 240 }]]]);
  await app.close();
});

test('list_products guarda em cache e update_product limpa', async () => {
  const { app, calls } = await appWith();
  const list = post('list_products', { p_limit: 120, p_offset: 0 });
  await app.inject(list);
  await app.inject(list);
  await app.inject(post('update_product', PRODUCT));
  await app.inject(list);
  assert.equal(calls.filter(([n]) => n === 'listProducts').length, 2);
  await app.close();
});

test('search_products usa search e limit sem prefixo', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('search_products', { search: 'dianabol', limit: 10 }));
  assert.deepEqual(res.json(), [{ id: 2 }]);
  assert.deepEqual(calls, [['searchProducts', ['dianabol', 10]]]);
  await app.close();
});

test('update_product envia os campos e responde com success', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('update_product', PRODUCT));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Produto atualizado com sucesso.', payload: [{ id: 5 }] });
  assert.equal((calls[0][1][0] as Record<string, unknown>).replenishment_is_recurring, true);
  await app.close();
});

test('update_product aceita descrição e notas longas (acima de 2 mil, até 10 mil caracteres)', async () => {
  const { app, calls } = await appWith();
  const long = 'é'.repeat(10_000);
  const res = await app.inject(post('update_product', { ...PRODUCT, description: long, notes: long, replenishment_notes: long }));
  assert.equal(res.statusCode, 200);
  assert.equal((calls[0][1][0] as Record<string, unknown>).description, long);
  await app.close();
});

test('update_product com descrição acima de 10 mil diz o campo e o limite', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('update_product', { ...PRODUCT, description: 'x'.repeat(10_001) }));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Descrição passou do limite de 10.000 caracteres.' });
  assert.deepEqual(calls, []);
  await app.close();
});

test('create-product com notas acima de 10 mil diz o campo e o limite', async () => {
  const { app, calls } = await appWith();
  const { id: _id, ...fields } = PRODUCT;
  const res = await app.inject(post('create-product', { ...fields, notes: 'x'.repeat(10_001) }));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Notas do catálogo passou do limite de 10.000 caracteres.' });
  assert.deepEqual(calls, []);
  await app.close();
});

test('corpo acima do limite da rota responde 413 com mensagem clara', async () => {
  const { app } = await appWith();
  const res = await app.inject(post('update_product', { ...PRODUCT, image_url: 'x'.repeat(200 * 1024) }));
  assert.equal(res.statusCode, 413);
  assert.match(res.json().message, /passaram do tamanho permitido/);
  await app.close();
});

test('update_product de produto inexistente responde 404', async () => {
  const { app } = await appWith(makeCatalogRepo({ updateProduct: async () => [] }));
  const res = await app.inject(post('update_product', PRODUCT));
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { success: false, message: 'Produto não encontrado.' });
  await app.close();
});

test('delete_product faz soft delete', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('delete_product', { id: 5 }));
  assert.deepEqual(res.json(), { success: true, message: 'Produto excluído com sucesso.', payload: [{ id: 5, is_deleted: true }] });
  assert.deepEqual(calls, [['softDeleteProduct', ['5']]]);
  await app.close();
});

test('marcas: lista e desativa', async () => {
  const { app, calls } = await appWith();
  assert.deepEqual((await app.inject(post('list_active_brands', { p_limit: 1000, p_page: 1 }))).json(), [{ id: 3, name: 'Landerlan' }]);
  const res = await app.inject(post('deactivate_brand_service_role', { id: 3 }));
  assert.deepEqual(res.json(), { success: true, message: 'Marca removida com sucesso.', payload: [{ id: 3, is_active: false }] });
  assert.deepEqual(calls, [['listActiveBrands', [1000, 1]], ['deactivateBrand', ['3']]]);
  await app.close();
});

test('grupos: lista (client_id do front é aceito e ignorado) e cria', async () => {
  const { app, calls } = await appWith();
  assert.deepEqual((await app.inject(post('get_product_groups', { client_id: 1, limit: 50, page: 2 }))).json(), [{ id: 4, name: 'Orais' }]);
  const res = await app.inject(post('create_product_group', { name: 'Orais', description: null, is_active: true }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json().product_group, { id: 9 });
  assert.deepEqual(calls, [
    ['getProductGroups', [{ limit: 50, page: 2 }]],
    ['createProductGroup', [{ name: 'Orais', description: null, isActive: true }]],
  ]);
  await app.close();
});

test('grupo com nome repetido responde 400 com a mensagem (o front não lê success:false)', async () => {
  const { app } = await appWith(makeCatalogRepo({
    createProductGroup: async () => ({ success: false, message: 'Já existe um grupo de produto com esse nome' }),
  }));
  const res = await app.inject(post('create_product_group', { name: 'Orais' }));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Já existe um grupo de produto com esse nome' });
  await app.close();
});

test('estoque mínimo usa product_id e minimum_stock', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('update_minimum_stock_service_role', { product_id: 5, minimum_stock: 3 }));
  assert.deepEqual(res.json(), { success: true, message: 'Estoque mínimo atualizado.' });
  assert.deepEqual(calls, [['updateMinimumStock', ['5', 3]]]);
  await app.close();
});

test('regra do banco (RAISE) volta como mensagem', async () => {
  const error = Object.assign(new Error('Marca não encontrada'), { code: 'P0001' });
  const { app } = await appWith(makeCatalogRepo({ deactivateBrand: async () => { throw error; } }));
  const res = await app.inject(post('deactivate_brand_service_role', { id: 99 }));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Marca não encontrada' });
  await app.close();
});

test('rotas de catálogo exigem login e validam ids', async () => {
  const { app, calls } = await appWith();
  for (const route of ['list_products', 'search_products', 'update_product', 'delete_product', 'list_active_brands',
    'deactivate_brand_service_role', 'get_product_groups', 'create_product_group', 'update_minimum_stock_service_role']) {
    assert.equal((await app.inject(post(route, {}, HEADERS))).statusCode, 401, route);
  }
  assert.equal((await app.inject(post('delete_product', { id: 'abc' }))).statusCode, 400);
  assert.equal((await app.inject(post('update_minimum_stock_service_role', { product_id: 5, minimum_stock: -1 }))).statusCode, 400);
  assert.equal((await app.inject(post('update_product', { ...PRODUCT, id: null }))).statusCode, 400);
  assert.deepEqual(calls, []);
  await app.close();
});

test('grupo duplicado barrado pelo banco vira 409, não 500', async () => {
  const error = Object.assign(new Error('duplicate key'), { code: '23505' });
  const { app } = await appWith(makeCatalogRepo({ createProductGroup: async () => { throw error; } }));
  const res = await app.inject(post('create_product_group', { name: 'Orais' }));
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json(), { success: false, message: 'Já existe um cadastro com esses dados.' });
  await app.close();
});

test('get-meta-products repassa a busca (vazia vira null)', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('get-meta-products', { search: ' dianabol ' }));
  assert.deepEqual(res.json(), [{ product_id: 1, title: 'Dianabol', stock: 3 }]);
  await app.inject(post('get-meta-products', { search: '  ' }));
  assert.deepEqual(calls, [['getMetaProducts', ['dianabol']], ['getMetaProducts', [null]]]);
  await app.close();
});

test('create_brand cria e responde no formato que o front lê', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('create_brand', { name: ' Landerlan ', description: null, logo_url: null, is_active: true }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Marca criada com sucesso.', payload: [{ id: 8, name: 'Landerlan' }] });
  assert.deepEqual(calls, [['createBrand', [{ name: 'Landerlan', description: null, logoUrl: null, isActive: true }]]]);
  await app.close();
});

test('create_brand com id edita a marca existente em vez de criar duplicada', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('create_brand', { id: 3, name: ' Landerlan ', is_active: false }));
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().message, 'Marca atualizada com sucesso.');
  assert.deepEqual(calls, [['updateBrand', ['3', { name: 'Landerlan', description: null, logoUrl: null, isActive: false }]]]);
  await app.close();
});

test('create_brand com id de marca inexistente responde 404', async () => {
  const { app } = await appWith(makeCatalogRepo({ updateBrand: async () => null }));
  const res = await app.inject(post('create_brand', { id: 999, name: 'X' }));
  assert.equal(res.statusCode, 404);
  await app.close();
});

test('marca repetida volta 400 com a mensagem do banco (o front aceita "já existe")', async () => {
  const error = Object.assign(new Error('Já existe uma marca com esse nome'), { code: 'P0001' });
  const { app } = await appWith(makeCatalogRepo({ createBrand: async () => { throw error; } }));
  const res = await app.inject(post('create_brand', { name: 'Landerlan' }));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Já existe uma marca com esse nome' });
  await app.close();
});

const NEW_PRODUCT = {
  code: ' P30 ', name: ' Dianabol ', description: 'x', brand_id: 3, image_url: 'https://x/y.png', cost_price: 10,
  sale_price: 30, margin_percent: 66.67, minimum_stock: 2, group_id: 4, supplier_id: '1', is_active: true,
};

test('create-product sem campo obrigatório ou com fornecedor inexistente vira 400', async () => {
  const { app } = await appWith();
  const { group_id: _omit, ...withoutGroup } = NEW_PRODUCT;
  assert.equal((await app.inject(post('create-product', withoutGroup))).statusCode, 400);
  await app.close();
  const error = Object.assign(new Error('fk'), { code: '23503' });
  const failing = await appWith(makeCatalogRepo({ createProduct: async () => { throw error; } }));
  const res = await failing.app.inject(post('create-product', NEW_PRODUCT));
  assert.deepEqual(res.json(), { success: false, message: 'Fornecedor ou grupo não encontrado.' });
  await failing.app.close();
});

const SALE = {
  payload: {
    user_phone: '5566999990000', catalog_id: '955507900848313', include_insurance: true, include_discount: false,
    insurance_base_value: 100, insurance_value: 15, insurance_rate: 15, idempotency_key: 'k-1', header_client_id: 7, client_id: 7,
    user_id: 'seller-user', seller_id: 2, seller_name: 'Erick', send_products_to_client: false, shipping_value: 0,
    products: [{ id: '5', quantity: 2, title: 'ignorado' }, { id: '6', quantity: 1 }],
  },
};

const salePost = (payload: unknown) => ({ method: 'POST' as const, url: '/website/orders/register_manual_sale', headers: AUTH_HEADERS, payload: payload as object });

test('register_manual_sale manda todos os produtos e só os campos do fluxo', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(salePost(SALE));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Venda criada com sucesso', payload: [{ sale_order_id: 500, status: 'paid' }] });
  assert.deepEqual(calls, [[
    'registerManualSale',
    [{
      header_client_id: 7, client_id: 7, user_id: 'seller-user', user_phone: '5566999990000', catalog_id: '955507900848313',
      include_insurance: true, insurance_base_value: 100, insurance_value: 15, insurance_rate: 15, include_discount: false,
      idempotency_key: 'k-1', products: [{ id: '5', quantity: 2 }, { id: '6', quantity: 1 }],
    }],
  ]]);
  await app.close();
});

test('register_manual_sale: erro devolvido pela função (sem lançar) vira 400, não sucesso', async () => {
  const { app } = await appWith(makeCatalogRepo({
    registerManualSale: async () => ({ message: 'Estoque insuficiente para o produto 5.', code: 'OUT_OF_STOCK' }),
  }));
  const res = await app.inject(salePost(SALE));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Estoque insuficiente para o produto 5.', code: 'OUT_OF_STOCK' });
  await app.close();
});

test('register_manual_sale não repassa mensagem com detalhe interno do banco', async () => {
  const { app } = await appWith(makeCatalogRepo({
    registerManualSale: async () => ({ message: 'duplicate key value violates unique constraint "sale_orders_pkey"', code: 'VALIDATION_ERROR' }),
  }));
  const res = await app.inject(salePost(SALE));
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().message, 'Não foi possível salvar. Revise os dados e tente novamente.');
  await app.close();
});

test('venda manual limpa os caches de produtos e da tela Início', async () => {
  const { app, calls } = await appWith();
  const list = post('list_products', { p_limit: 100 });
  await app.inject(list);
  await app.inject(salePost(SALE));
  await app.inject(list);
  assert.equal(calls.filter(([name]) => name === 'listProducts').length, 2);
  await app.close();
});

test('register_manual_sale exige payload com produtos', async () => {
  const { app, calls } = await appWith();
  assert.equal((await app.inject(salePost({}))).statusCode, 400);
  assert.equal((await app.inject(salePost({ payload: { client_id: 7 } }))).statusCode, 400);
  assert.equal((await app.inject(salePost({ payload: { products: [{ id: '5' }] } }))).statusCode, 400);
  assert.deepEqual(calls, []);
  await app.close();
});

test('create-product repassa o formulário inteiro (não só os 6 campos)', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject(post('create-product', { ...NEW_PRODUCT, replenishment_interval_days: 30, campo_estranho: 'x' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Produtos criados com sucesso', payload: [{ id: 30, code: 'P30' }] });
  assert.deepEqual(calls, [[
    'createProduct',
    [{
      code: 'P30', name: 'Dianabol', description: 'x', brand_id: '3', image_url: 'https://x/y.png', cost_price: 10, sale_price: 30,
      margin_percent: 66.67, minimum_stock: 2, group_id: '4', supplier_id: '1', is_active: true, replenishment_interval_days: 30,
    }],
  ]]);
  await app.close();
});

test('create-product com código repetido vira 409', async () => {
  const error = Object.assign(new Error('duplicate key value violates unique constraint "products_code_key"'), { code: '23505' });
  const { app } = await appWith(makeCatalogRepo({ createProduct: async () => { throw error; } }));
  const res = await app.inject(post('create-product', NEW_PRODUCT));
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json(), { success: false, message: 'Já existe um cadastro com esses dados.' });
  await app.close();
});
