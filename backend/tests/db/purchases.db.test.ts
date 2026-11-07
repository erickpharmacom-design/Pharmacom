import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgReplenishmentRepository } from '../../src/inventory/replenishment.repository.js';
import { createPgPurchasesRepository } from '../../src/purchases/purchases.repository.js';
import { pricePurchase, type PurchaseInput } from '../../src/purchases/purchases.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url, max: 4 });
});
after(async () => pool?.end());

// Commita de verdade (o repositório abre transações próprias): limpa no fim.
test('compra em dólar com freteiro → pagamento → recebimento cria camada; venda consome PEPS; devolução volta', { skip }, async () => {
  const q = <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => pool.query<T>(sql, params);
  const created: { user?: string; suppliers: number[]; account?: number; product?: number; purchase?: number; sale?: number; types: number[] } = {
    suppliers: [],
    types: [],
  };
  try {
    const user = (await q<{ id: string }>(`insert into sessions_hub.users (email, password_hash) values ('compras@teste.local', 'x') returning id`)).rows[0].id;
    created.user = user;
    for (const [code, operation] of [['purchase', 'in'], ['sale', 'out'], ['adjustment_in', 'in']] as const) {
      const found = (await q<{ id: number }>('select id::int from inventory.movement_types where code = $1', [code])).rows[0];
      if (!found) created.types.push((await q<{ id: number }>(`insert into inventory.movement_types (id, code, name, operation) overriding system value
                select coalesce(max(id), 0) + 1, $1, $1, $2 from inventory.movement_types returning id::int`, [code, operation])).rows[0].id);
    }
    const typeId = async (code: string) => (await q<{ id: number }>('select id::int from inventory.movement_types where code = $1', [code])).rows[0].id;
    const supplier = (await q<{ id: number }>(`insert into contacts.suppliers (company_name, lead_time_days) values ('Fornecedor PEPS', 20) returning id::int`)).rows[0].id;
    const freighter = (await q<{ id: number }>(`insert into contacts.suppliers (company_name, supplier_kind) values ('Freteiro PEPS', 'freight') returning id::int`)).rows[0].id;
    created.suppliers.push(supplier, freighter);
    created.account = (await q<{ id: number }>(
      `insert into finance.accounts (name, account_type, opening_balance, opening_date) values ('Conta compras teste', 'wallet', 0, '2026-01-01') returning id::int`,
    )).rows[0].id;
    const product = (await q<{ id: number }>(`insert into catalog.products (code, name, cost_price, sale_price) values ('peps-db', 'Produto PEPS', 100, 200) returning id::int`)).rows[0].id;
    created.product = product;

    // Estoque antigo: 10 un a R$ 100.
    await q(`select inventory.create_stock_movement($1, $2, 10, 100, 'manual_adjustment_in', p_moved_at => '2026-10-01T12:00:00Z')`, [product, await typeId('adjustment_in')]);

    // Compra: 10 un a US$ 20 com cotação 5 e freteiro a 20% → custo final R$ 120.
    const repo = createPgPurchasesRepository(pool);
    const input: PurchaseInput = {
      supplier_id: supplier,
      order_date: '2026-11-01',
      currency: 'USD',
      exchange_rate: 5,
      exchange_rate_source: 'manual',
      freight_supplier_id: freighter,
      freight_mode: 'percent',
      freight_value: 20,
      expected_delivery: null,
      notes: null,
      items: [{ product_id: product, quantity: 10, unit_price: 20 }],
    };
    const priced = pricePurchase(input);
    const purchase = await repo.create(input, priced.items, user);
    created.purchase = purchase;
    assert.equal(await repo.pay(purchase, { account_id: created.account, date: '2026-11-02', goods_brl: priced.totals.goods_brl, freight_brl: priced.totals.freight_brl }, user), 'paid');
    const paid = await repo.get(purchase);
    assert.deepEqual(paid!.payments.map((item) => item.amount), [1000, 200]);
    assert.deepEqual((await repo.inTransit()).find((row) => row.product_id === product), { product_id: product, quantity: 10 });
    assert.equal(await repo.update(purchase, input, priced.items, user), 'not_draft');

    assert.equal(await repo.receive(purchase, { date: '2026-11-05', items: [{ item_id: paid!.items[0].id, quantity: 10 }] }, user), 'received');
    assert.equal(await repo.undoPayment(purchase, user), 'has_receipts');
    const layers = await createPgReplenishmentRepository(pool).layers(product);
    assert.deepEqual(
      layers.map((layer) => [layer.source, layer.remaining, layer.unit_cost]),
      [['adjustment', 10, 100], ['purchase', 10, 120]],
    );

    // Venda de 12: as 10 primeiras a R$ 100, 2 a R$ 120 → CMV 1.240 gravado no item.
    const client = (await q<{ id: number }>(`insert into contacts.clients (full_name) values ('Cliente PEPS') returning id::int`).catch(async () =>
      q<{ id: number }>('select id::int from contacts.clients limit 1'))).rows[0].id;
    const sale = (await q<{ id: number }>(`insert into orders.sale_orders (client_id, status, total_amount) values ($1, 'paid', 2400) returning id::int`, [client])).rows[0].id;
    created.sale = sale;
    await q(`insert into orders.sale_order_items (sale_order_id, product_id, quantity, unit_price) values ($1, $2, 12, 200)`, [sale, product]);
    await q(`select inventory.create_stock_movement($1, $2, 12, null, 'sale_order', $3)`, [product, await typeId('sale'), sale]);
    const item = (await q<{ cmv_cost: number; cmv_flagged: boolean }>(`select cmv_cost::float8, cmv_flagged from orders.sale_order_items where sale_order_id = $1`, [sale])).rows[0];
    assert.deepEqual(item, { cmv_cost: 1240, cmv_flagged: false });

    // Mudar o custo do cadastro não muda o CMV gravado.
    await q('update catalog.products set cost_price = 999 where id = $1', [product]);
    assert.equal((await q<{ c: number }>(`select cmv_cost::float8 as c from orders.sale_order_items where sale_order_id = $1`, [sale])).rows[0].c, 1240);

    // Devolução de 2 volta para a camada de R$ 120.
    await q(`select inventory.create_stock_movement($1, $2, 2, null, 'sale_order_cancel', $3)`, [product, await typeId('adjustment_in'), sale]);
    const after = await createPgReplenishmentRepository(pool).layers(product);
    assert.deepEqual(after.filter((layer) => layer.remaining > 0).map((layer) => [layer.source, layer.remaining]), [['purchase', 10]]);
    assert.equal((await q<{ n: number }>('select count(*)::int as n from inventory.cost_layer_errors')).rows[0].n, 0);
  } finally {
    if (created.product) {
      await q('delete from inventory.cost_consumptions where product_id = $1', [created.product]);
      await q('delete from inventory.cost_layers where product_id = $1', [created.product]);
      await q('delete from inventory.stock_movements where product_id = $1', [created.product]);
      await q('delete from inventory.stock_balances where product_id = $1', [created.product]);
    }
    if (created.sale) await q('delete from orders.sale_orders where id = $1', [created.sale]);
    if (created.purchase) {
      await q(`delete from finance.transactions where reference_type = 'expense' and reference_id in (select id from finance.expenses where purchase_order_id = $1)`, [created.purchase]);
      await q('delete from finance.expenses where purchase_order_id = $1', [created.purchase]);
      await q('delete from orders.purchase_orders where id = $1', [created.purchase]);
    }
    if (created.product) await q('delete from catalog.products where id = $1', [created.product]);
    if (created.suppliers.length) await q('delete from contacts.suppliers where id = any($1)', [created.suppliers]);
    if (created.account) await q('delete from finance.accounts where id = $1', [created.account]);
    if (created.types.length) await q('delete from inventory.movement_types where id = any($1)', [created.types]);
    if (created.user) {
      await q('delete from hub.audit_log where user_id = $1', [created.user]);
      await q('delete from sessions_hub.users where id = $1', [created.user]);
    }
  }
});
