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

test('meta do mês: cada mudança de valor fica no histórico com quem alterou', { skip }, async () => {
  const repo = createPgDashboardRepository(pool);
  const { rows } = await pool.query<{ id: string }>(
    `insert into sessions_hub.users (email, password_hash) values ('meta@teste.local', 'x') returning id`,
  );
  const userId = rows[0].id;
  try {
    await repo.saveMonthlyGoal('2026-11', 50_000, userId);
    await repo.saveMonthlyGoal('2026-11', 50_000, userId); // mesmo valor: não registra
    await repo.saveMonthlyGoal('2026-11', 42_000, userId);
    await pool.query(`update orders.monthly_goals set revenue_goal = 40000 where goal_month = '2026-11-01'`);
    await repo.saveMonthlyGoal('2026-11', null, null);

    assert.deepEqual(await repo.monthlyGoals(), []);
    const changes = (await repo.goalChanges(10)).reverse();
    assert.deepEqual(
      changes.map(({ month, old_revenue_goal, new_revenue_goal, changed_by }) => [month, old_revenue_goal, new_revenue_goal, changed_by]),
      [
        ['2026-11', null, 50_000, 'meta@teste.local'],
        ['2026-11', 50_000, 42_000, 'meta@teste.local'],
        ['2026-11', 42_000, 40_000, 'Fora do painel (hub)'],
        ['2026-11', 40_000, null, 'Fora do painel (hub)'],
      ],
    );
    for (const change of changes) {
      assert.equal(typeof change.revenue_at_change, 'number');
      assert.match(change.changed_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    }
    assert.ok(Array.isArray(await repo.revenueByMonth('2025-01')));
  } finally {
    await pool.query('delete from orders.monthly_goal_changes');
    await pool.query('delete from orders.monthly_goals');
    await pool.query('delete from sessions_hub.users where id = $1', [userId]);
  }
});
