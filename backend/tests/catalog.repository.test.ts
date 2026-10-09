import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgCatalogRepository, PRODUCT_UPDATE_FIELDS } from '../src/catalog/catalog.repository.js';
import { fakeDb } from './fake-db.js';

test('listProducts pagina sobre list_products mantendo a ordem da função', async () => {
  const db = fakeDb(() => [{ result: [{ id: 1 }] }]);
  const rows = await createPgCatalogRepository(db as never).listProducts({
    search: null, groupId: null, supplierId: null, isActive: null, limit: 120, offset: 240,
  });
  assert.equal(
    db.calls[0].sql,
    "select coalesce(jsonb_agg(to_jsonb(t) - 'ordinality' order by t.ordinality), '[]'::jsonb) as result from (select * from catalog.list_products(p_search => $1, p_group_id => $2::bigint, p_supplier_id => $3::bigint, p_is_active => $4::boolean) with ordinality order by ordinality limit $5 offset $6) t",
  );
  assert.deepEqual(db.calls[0].params, [null, null, null, null, 120, 240]);
  assert.deepEqual(rows, [{ id: 1 }]);
});

test('searchProducts usa search_products', async () => {
  const db = fakeDb(() => [{ result: [] }]);
  await createPgCatalogRepository(db as never).searchProducts('dianabol', 10);
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from catalog.search_products(p_search => $1, p_limit => $2) t");
  assert.deepEqual(db.calls[0].params, ['dianabol', 10]);
});

test('updateProduct chama update_product1 com os 23 campos nomeados', async () => {
  const db = fakeDb(() => [{ result: [{ id: 5 }] }]);
  const fields = Object.fromEntries(PRODUCT_UPDATE_FIELDS.map(([name]) => [name, null]));
  const rows = await createPgCatalogRepository(db as never).updateProduct({ ...fields, id: 5, name: 'X' });
  assert.equal(PRODUCT_UPDATE_FIELDS.length, 23);
  assert.match(db.calls[0].sql, /^select coalesce\(jsonb_agg\(t\), '\[\]'::jsonb\) as result from catalog\.update_product1\(id => \$1::bigint, code => \$2, name => \$3, /);
  assert.equal(db.calls[0].params.length, 23);
  assert.equal(db.calls[0].params[0], 5);
  assert.equal(db.calls[0].params[2], 'X');
  assert.deepEqual(rows, [{ id: 5 }]);
});

test('softDeleteProduct usa soft_delete_product', async () => {
  const db = fakeDb(() => [{ result: { id: 5, is_deleted: true } }]);
  await createPgCatalogRepository(db as never).softDeleteProduct('5');
  assert.equal(db.calls[0].sql, 'select to_jsonb(t) as result from catalog.soft_delete_product(p_product_id => $1::bigint) t');
  assert.deepEqual(db.calls[0].params, ['5']);
});

test('marcas: lista ativa e desativação recebendo o JSON', async () => {
  const db = fakeDb(() => [{ result: [] }]);
  const repo = createPgCatalogRepository(db as never);
  await repo.listActiveBrands(1000, 1);
  await repo.deactivateBrand('7');
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from catalog.list_active_brands(p_limit => $1, p_page => $2) t");
  assert.equal(db.calls[1].sql, 'select catalog.deactivate_brand_service_role($1::jsonb) as result');
  assert.deepEqual(db.calls[1].params, ['{"id":"7"}']);
});

test('grupos: lista sem p_client_id (ignorado pela função) e criação', async () => {
  const db = fakeDb(() => [{ result: [] }]);
  const repo = createPgCatalogRepository(db as never);
  await repo.getProductGroups({ limit: 50, page: 2 });
  await repo.createProductGroup({ name: 'Orais', description: null, isActive: true });
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from catalog.get_product_groups(p_limit => $1, p_page => $2) t");
  assert.deepEqual(db.calls[0].params, [50, 2]);
  assert.equal(db.calls[1].sql, 'select catalog.create_product_group(p_name => $1, p_description => $2, p_is_active => $3::boolean) as result');
  assert.deepEqual(db.calls[1].params, ['Orais', null, true]);
});

test('estoque mínimo usa os nomes de parâmetro da função', async () => {
  const db = fakeDb(() => [{ result: null }]);
  await createPgCatalogRepository(db as never).updateMinimumStock('5', 3);
  assert.equal(db.calls[0].sql, 'select catalog.update_minimum_stock_service_role(product_id => $1::bigint, minimum_stock => $2::numeric) as result');
  assert.deepEqual(db.calls[0].params, ['5', 3]);
});

test('getMetaProducts e createBrand chamam as funções existentes', async () => {
  const db = fakeDb(() => [{ result: [] }]);
  const repo = createPgCatalogRepository(db as never);
  await repo.getMetaProducts('dianabol');
  await repo.createBrand({ name: 'Landerlan', description: null, logoUrl: null, isActive: true });
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from catalog.get_available_meta_catalog_products(p_search => $1) t");
  assert.deepEqual(db.calls[0].params, ['dianabol']);
  assert.equal(db.calls[1].sql, 'select to_jsonb(t) as result from catalog.create_brand(p_name => $1, p_description => $2, p_logo_url => $3, p_is_active => $4::boolean) t');
  assert.deepEqual(db.calls[1].params, ['Landerlan', null, null, true]);
});

test('createProduct e registerManualSale chamam as funções dos fluxos', async () => {
  const db = fakeDb(() => [{ result: { id: 1 } }]);
  const repo = createPgCatalogRepository(db as never);
  await repo.createProduct({ name: 'X', code: 'P1', supplierId: '1', groupId: '4', costPrice: 10, marginPercent: 50 });
  await repo.registerManualSale({ client_id: 7, products: [{ id: '5', quantity: 2 }] });
  assert.equal(db.calls[0].sql, 'select to_jsonb(t) as result from catalog.create_product(p_name => $1, p_code => $2, p_supplier_id => $3::bigint, p_group_id => $4::bigint, p_cost_price => $5::numeric, p_margin_percent => $6::numeric) t');
  assert.deepEqual(db.calls[0].params, ['X', 'P1', '1', '4', 10, 50]);
  assert.equal(db.calls[1].sql, 'select orders.register_manual_sale($1::jsonb) as result');
  assert.deepEqual(db.calls[1].params, ['{"client_id":7,"products":[{"id":"5","quantity":2}]}']);
});
