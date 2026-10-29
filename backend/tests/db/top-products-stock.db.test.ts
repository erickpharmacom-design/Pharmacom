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

// Só confere que a consulta roda no schema real e devolve números (o banco de teste pode estar vazio).
test('mais vendidos × estoque: consulta válida e tipos numéricos', { skip }, async () => {
  const repo = createPgDashboardRepository(pool);
  const rows = await repo.topProductsStock({ startDate: '2020-01-01', endDate: '2030-12-31', limit: 5 });
  assert.ok(Array.isArray(rows));
  assert.ok(rows.length <= 5);
  for (const row of rows) {
    assert.equal(typeof row.units, 'number');
    assert.equal(typeof row.stock, 'number');
  }
});
