import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgDashboardRepository } from '../../src/dashboard/dashboard.repository.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());

// Tudo numa transação desfeita no fim: o banco de teste volta como estava.
const inRollback = async (run: (db: pg.PoolClient) => Promise<void>) => {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await run(db);
  } finally {
    await db.query('rollback');
    db.release();
  }
};

const seed = async (db: pg.PoolClient) => {
  const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const type = await one(`insert into contacts.contact_types (name) values ('Teste análise') returning id`);
  const product = await one(
    `insert into catalog.products (code, name, cost_price, sale_price) values ('ANL-1', 'Produto análise', 40, 100) returning id`,
  );
  const client = async (name: string, phone: string) =>
    one(`insert into contacts.clients (contact_type_id, full_name, phone) values ($1, $2, $3) returning id`, [type, name, phone]);
  const sale = async (clientId: string, paidAt: string, qty: number) => {
    const id = await one(
      `insert into orders.sale_orders (client_id, status, total_amount, created_at) values ($1, 'paid', $2, $3) returning id`,
      [clientId, qty * 100, paidAt],
    );
    await db.query(
      `insert into orders.sale_order_items (sale_order_id, product_id, quantity, unit_price, total_amount) values ($1, $2, $3, 100, $4)`,
      [id, product, qty, qty * 100],
    );
    await db.query(
      `insert into orders.abacatepay_payments (sale_order_id, external_id, payment_method, payment_status, paid_at, processed_at)
       values ($1, $2, 'PIX', 'paid', $3, $3)`,
      [id, `anl-${id}`, paidAt],
    );
    return id;
  };

  const partner = await one(`insert into contacts.athletes (name, profile_type) values ('Parceiro análise', 'site') returning id`);
  const agreement = await one(`insert into contacts.partner_agreements (partner_id, total_amount) values ($1, 500) returning id`, [partner]);
  await db.query(
    `insert into contacts.partner_payments (partner_id, agreement_id, payment_type, amount, created_at)
     values ($1, $2, 'cash', 300, '2026-10-10T15:00:00Z'), ($1, $2, 'product', 200, '2026-10-11T15:00:00Z')`,
    [partner, agreement],
  );

  // Cliente novo vindo do parceiro (primeira compra) e cliente antigo que voltou pelo parceiro.
  const fresh = await client('Novo do parceiro', '11999990001');
  const old = await client('Antigo', '11999990002');
  const freshSale = await sale(fresh, '2026-10-12T15:00:00Z', 2);
  await sale(old, '2026-03-01T15:00:00Z', 1);
  const oldSale = await sale(old, '2026-10-15T15:00:00Z', 1);
  for (const [saleId, clientId, phone, amount, soldAt] of [[freshSale, fresh, '11999990001', 200, '2026-10-12T15:00:00Z'], [oldSale, old, '11999990002', 100, '2026-10-15T15:00:00Z']]) {
    const lead = await one(`insert into contacts.athlete_leads (athlete_id, phone) values ($1, $2) returning id`, [partner, phone]);
    await db.query(
      `insert into contacts.athlete_sale_attributions (athlete_id, athlete_lead_id, sale_order_id, client_id, phone, sale_amount, sold_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [partner, lead, saleId, clientId, phone, amount, soldAt],
    );
  }
  return { partner: Number(partner), product: Number(product), fresh: Number(fresh), old: Number(old) };
};

test('resultado por parceiro: receita, CMV, custo do período e só clientes novos no CAC', { skip }, async () => {
  await inRollback(async (db) => {
    const ids = await seed(db);
    const repo = createPgDashboardRepository(db);
    const rows = await repo.partnerResultRows({ startDate: '2026-10-01', endDate: '2026-10-31' });
    const row = rows.find((item) => item.partner_id === ids.partner);
    assert.deepEqual(row, {
      partner_id: ids.partner,
      name: 'Parceiro análise',
      profile_type: 'site',
      is_active: true,
      revenue: 300,
      sales: 2,
      cmv: 120,
      cost_cash: 300,
      cost_products: 200,
      new_clients: 1,
    });
    // Fora do período: sem venda nem custo.
    const before = await repo.partnerResultRows({ startDate: '2026-01-01', endDate: '2026-01-31' });
    assert.equal(before.find((item) => item.partner_id === ids.partner)?.cost_cash, 0);
  });
});

test('clientes: pedidos, receita, lucro e datas de compra', { skip }, async () => {
  await inRollback(async (db) => {
    const ids = await seed(db);
    const repo = createPgDashboardRepository(db);
    const rows = await repo.customerRows();
    const old = rows.find((item) => item.client_id === ids.old)!;
    assert.equal(old.orders, 2);
    assert.equal(old.revenue, 200);
    assert.equal(old.profit, 120);
    assert.equal(old.first_purchase, '2026-03-01');
    assert.equal(old.last_purchase, '2026-10-15');
    assert.equal(typeof old.days_since_last, 'number');
  });
});

test('curva ABC: receita por produto no intervalo', { skip }, async () => {
  await inRollback(async (db) => {
    const ids = await seed(db);
    const repo = createPgDashboardRepository(db);
    const rows = await repo.abcProductRows({ startDate: '2026-10-01', endDate: '2026-10-31' });
    const product = rows.find((item) => item.product_id === ids.product);
    assert.deepEqual(product && { units: product.units, revenue: product.revenue }, { units: 3, revenue: 300 });
  });
});
