import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgDashboardRepository } from '../../src/dashboard/dashboard.repository.js';
import { createPgFinanceReportsRepository } from '../../src/finance/reports.repository.js';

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

test('caixa, metas, projeção, rentabilidade e exportação: consultas válidas no schema real', { skip }, async () => {
  const q = <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => pool.query<T>(sql, params);
  const created: { account?: number; expense?: number; user?: string } = {};
  try {
    created.user = (await q<{ id: string }>(`insert into sessions_hub.users (email, password_hash) values ('relatorios@teste.local', 'x') returning id`)).rows[0].id;
    created.account = (await q<{ id: number }>(
      `insert into finance.accounts (name, account_type, opening_balance, opening_date) values ('Conta relatórios', 'wallet', 1000, '2026-01-01') returning id::int`,
    )).rows[0].id;
    created.expense = (await q<{ id: number }>(
      `insert into finance.expenses (description, category, amount, competence_month, due_date, account_id, cost_type)
       values ('Aluguel teste', 'administrative', 300, '2026-10-01', '2026-10-10', $1, 'fixed') returning id::int`,
      [created.account],
    )).rows[0].id;
    await q(
      `insert into finance.transactions (account_id, transaction_type, amount, category, reference_type, reference_id, occurred_at)
       values ($1, 'out', 300, 'expense', 'expense', $2, '2026-10-10T15:00:00Z')`,
      [created.account, created.expense],
    );
    await q(
      `insert into finance.expense_attachments (expense_id, file_name, content_type, size_bytes, content) values ($1, 'recibo.pdf', 'application/pdf', 3, '\\x414243')`,
      [created.expense],
    );

    const repo = createPgFinanceReportsRepository(pool);
    const accounts = await repo.cashAccounts('2026-10-01', '2026-10-31');
    assert.equal(accounts.find((row) => row.id === created.account)?.opening, 1000);
    const flows = await repo.cashFlows('2026-10-01', '2026-10-31');
    assert.deepEqual(flows.filter((row) => row.account_id === created.account), [{ account_id: created.account, kind: 'expenses', amount: 300 }]);
    const history = await repo.cashHistory('2026-09', '2026-11');
    assert.equal(history.length, 3);
    assert.equal(typeof history[0].closing, 'number');
    assert.equal(typeof (await repo.balanceOn('2026-11-07')), 'number');
    assert.ok(Array.isArray(await repo.openReceivables()));
    assert.ok(Array.isArray(await repo.openExpenses('2027-01-31')));
    // O banco local pode ter outras despesas de outubro: confere que esta entrou.
    assert.ok((await repo.futureExpenses('2026-10', '2026-12')).find((row) => row.month === '2026-10')!.expenses >= 300);

    await repo.saveGoals({ gross_margin_min: 35, ebitda_margin_min: null, cash_min: 5000, runway_min_months: 3, cac_max: null, mer_min: 4 }, created.user);
    assert.deepEqual(await repo.goals(), { gross_margin_min: 35, ebitda_margin_min: null, cash_min: 5000, runway_min_months: 3, cac_max: null, mer_min: 4 });
    await repo.saveProjectionSettings({ pessimistic_pct: -3, base_pct: 1, optimistic_pct: 6 }, created.user);
    assert.deepEqual(await repo.projectionSettings(), { pessimistic_pct: -3, base_pct: 1, optimistic_pct: 6 });

    const profit = await repo.profitabilityRows('2026-01-01', '2026-12-31');
    assert.ok(Array.isArray(profit.orders) && Array.isArray(profit.items));
    assert.ok(Array.isArray(await repo.exportRevenues('2026-10')));
    const expenses = await repo.exportExpenses('2026-10');
    const exported = expenses.find((row) => row.source === 'expense' && row.id === created.expense)!;
    assert.equal(exported.paid_amount, 300);
    assert.equal(exported.account_name, 'Conta relatórios');
    assert.equal(exported.attachments, 1);
    const files = await repo.exportAttachments('2026-10');
    assert.equal(files.find((file) => file.expense_id === created.expense)?.content.toString(), 'ABC');

    // DRE completa com despesa da competência.
    const statement = await createPgDashboardRepository(pool).incomeStatement({ startDate: '2026-10-01', endDate: '2026-10-31' });
    const october = statement.months.find((row) => row.month === '2026-10')!;
    assert.ok(october.administrative >= 300);
    assert.ok(october.fixed_expenses >= 300);
  } finally {
    await q('delete from finance.goals');
    await q('delete from finance.projection_settings');
    if (created.expense) {
      await q(`delete from finance.transactions where reference_type = 'expense' and reference_id = $1`, [created.expense]);
      await q('delete from finance.expenses where id = $1', [created.expense]);
    }
    if (created.account) await q('delete from finance.accounts where id = $1', [created.account]);
    if (created.user) {
      await q('delete from hub.audit_log where user_id = $1', [created.user]);
      await q('delete from sessions_hub.users where id = $1', [created.user]);
    }
  }
});
