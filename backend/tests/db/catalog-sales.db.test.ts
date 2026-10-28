import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgCatalogRepository } from '../../src/catalog/catalog.repository.js';
import { createRpc } from '../../src/db/rpc.js';
import { registerManualSale, type ManualSaleInput } from '../../src/sales/manual-sale.js';

// Contra as funções REAIS de produção carregadas no Postgres do Docker. Nunca roda contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());

beforeEach(async () => {
  if (!url) return;
  await pool.query(`
    truncate orders.abacatepay_webhook_events, orders.sale_order_tracking, inventory.stock_movements,
             inventory.stock_balances, hub.shipments cascade;
    delete from orders.abacatepay_payments; delete from orders.sale_order_items; delete from orders.sale_orders;
    delete from contacts.clients; delete from catalog.products; delete from catalog.brands;
    delete from catalog.product_groups; delete from contacts.contact_types;
    insert into contacts.contact_types (id, name) overriding system value values (1, 'Cliente');
    insert into catalog.product_groups (id, name) overriding system value values (5, 'Suplementos');
    insert into contacts.clients (id, contact_type_id, full_name, phone) overriding system value
      values (1, 1, 'Ana Souza', '5511988887777');
    -- id fixo acima não avança a sequência: sem isso, o próximo cadastro tenta o id 1 de novo.
    select setval(pg_get_serial_sequence('contacts.clients', 'id'), 1000);
    delete from inventory.movement_types;
    insert into inventory.movement_types (id, code, name, operation) overriding system value
      values (1, 'entrada', 'Entrada', 'in'), (2, 'venda', 'Venda', 'out');
    delete from contacts.sellers;
    insert into sessions_hub.users (id, email, password_hash)
      values ('00000000-0000-0000-0000-000000000001', 'vendedor@teste.local', 'x') on conflict (id) do nothing;
    insert into contacts.sellers (id, name, user_id) overriding system value
      values (3, 'Vendedor', '00000000-0000-0000-0000-000000000001');
  `);
});

test('cria produto com o cadastro completo numa única instrução', { skip }, async () => {
  const repo = createPgCatalogRepository(pool);
  const row = (await repo.createProduct({
    code: 'P-1',
    name: 'Produto Novo',
    group_id: 5,
    cost_price: 100,
    margin_percent: 50,
    description: 'Descrição',
    barcode: '789',
    minimum_stock: 3,
    notes: 'obs',
  })) as Record<string, unknown>;

  const { rows: [saved] } = await pool.query(
    'select code, name, group_id::int, description, barcode, minimum_stock::int, notes, sale_price::float, is_active from catalog.products where id = $1',
    [row.id],
  );
  assert.deepEqual(
    { ...saved, sale_price: saved.sale_price > 0 },
    { code: 'P-1', name: 'Produto Novo', group_id: 5, description: 'Descrição', barcode: '789', minimum_stock: 3, notes: 'obs', sale_price: true, is_active: true },
  );
});

test('marca: cria sem id e atualiza com id, sem duplicar', { skip }, async () => {
  const repo = createPgCatalogRepository(pool);
  const created = (await repo.createBrand({ name: 'Marca A', description: null, logoUrl: null, isActive: true })) as { id: number };
  const updated = (await repo.updateBrand(String(created.id), { name: 'Marca B', description: 'd', logoUrl: null, isActive: false })) as Record<string, unknown>;

  assert.equal(updated.name, 'Marca B');
  const { rows } = await pool.query('select name, is_active from catalog.brands');
  assert.deepEqual(rows, [{ name: 'Marca B', is_active: false }]);
  assert.equal(await repo.updateBrand('999999', { name: 'X', description: null, logoUrl: null, isActive: true }), null);
});

async function seedProduct() {
  await pool.query(`insert into catalog.products (id, code, name, group_id, cost_price, sale_price) overriding system value
                    values (10, 'P10', 'Produto Teste', 5, 50, 150);
                    insert into inventory.stock_balances (product_id, quantity) values (10, 50)`);
}

const sale = (overrides: Partial<ManualSaleInput> = {}): ManualSaleInput => ({
  phone: '+55 11 98888-7777',
  client_name: 'Ana Souza',
  user_id: '00000000-0000-0000-0000-000000000001',
  user_phone: '11977776666',
  seller_id: 3,
  catalog_id: 'cat',
  include_delivery: true,
  address: { zip_code: '01310-100', street: 'Rua B', number: '2', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'SP' },
  products: [{ id: '10', quantity: 2 }],
  shipping_value: 25,
  idempotency_key: 'venda-teste-0001',
  ...overrides,
});

function enqueueSpy() {
  const jobs: unknown[] = [];
  return { jobs, enqueue: (async (...args: unknown[]) => (jobs.push(args), '1')) as never };
}

test('venda com frete: usa o cliente do telefone, grava o endereço de entrega e agenda a etiqueta', { skip }, async (t) => {
  await seedProduct();
  const { jobs, enqueue } = enqueueSpy();
  let result;
  try {
    result = await registerManualSale({ rpc: createRpc(pool), enqueue }, sale());
  } catch (error) {
    // Regras da função de produção (ex.: estoque, vendedor) aparecem aqui com a mensagem real.
    t.diagnostic(String((error as Error).message));
    throw error;
  }

  assert.equal(result.clientId, '1', 'achou a Ana pelo telefone');
  const { rows: [client] } = await pool.query('select delivery_street, delivery_zip_code from contacts.clients where id = 1');
  assert.deepEqual(client, { delivery_street: 'Rua B', delivery_zip_code: '01310100' });
  const { rows: [order] } = await pool.query('select status, client_id::int from orders.sale_orders where id = $1', [result.saleOrderId]);
  assert.deepEqual(order, { status: 'paid', client_id: 1 });
  assert.deepEqual(jobs[0], [
    'shipping.create_label',
    { sale_order_id: result.saleOrderId, source: 'manual_sale' },
    { dedupeKey: `label:${result.saleOrderId}`, maxAttempts: 12 },
  ]);

  // Mesmo envio de novo (mesma chave): mesma venda.
  const again = await registerManualSale({ rpc: createRpc(pool), enqueue }, sale());
  assert.equal(again.saleOrderId, result.saleOrderId);
});

test('venda sem frete para cliente novo: cadastra e registra, sem etiqueta', { skip }, async () => {
  await seedProduct();
  const { jobs, enqueue } = enqueueSpy();
  const result = await registerManualSale(
    { rpc: createRpc(pool), enqueue },
    sale({ phone: '21966665555', client_name: 'Bruno Lima', include_delivery: false, address: null, idempotency_key: 'venda-teste-0002' }),
  );

  const { rows: [client] } = await pool.query('select full_name, phone, contact_type_id::int from contacts.clients where id = $1', [result.clientId]);
  assert.deepEqual(client, { full_name: 'Bruno Lima', phone: '21966665555', contact_type_id: 1 });
  assert.equal(result.labelScheduled, false);
  assert.equal(jobs.length, 0);
});

test('vendedor inativo: a recusa do banco vira mensagem para a tela', { skip }, async () => {
  await seedProduct();
  await pool.query('update contacts.sellers set is_active = false');
  await assert.rejects(
    registerManualSale({ rpc: createRpc(pool), enqueue: enqueueSpy().enqueue }, sale()),
    (error: Error) => error.name === 'Error' && /Vendedor não encontrado ou inativo/.test(error.message),
  );
});
