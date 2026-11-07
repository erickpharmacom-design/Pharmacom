import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgAccountsRepository } from '../../src/finance/accounts.repository.js';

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

test('contas: saldo por data, lançamento, transferência e remoção com auditoria', { skip }, async () => {
  const db = await pool.connect();
  try {
    await db.query('begin');
    const repo = createPgAccountsRepository(db);
    const { rows: users } = await db.query<{ id: string }>(
      `insert into sessions_hub.users (email, password_hash) values ('caixa@teste.local', 'x') returning id`,
    );
    const user = users[0].id;
    const base = { account_type: 'wallet' as const, is_active: true, notes: null };
    const central = await repo.createAccount({ ...base, name: 'Central teste', is_central: true, opening_balance: 1000, opening_date: '2026-11-07' }, user);
    const receiving = await repo.createAccount({ ...base, name: 'Recebimento teste', is_central: false, opening_balance: 200, opening_date: '2026-11-07' }, user);

    const balances = async (day: string) =>
      Object.fromEntries((await repo.listAccounts(day)).filter((a) => [central, receiving].includes(a.id)).map((a) => [a.name, a.balance]));

    // Saldo na abertura = saldo inicial; antes da abertura a conta não existe.
    assert.deepEqual(await balances('2026-11-07'), { 'Central teste': 1000, 'Recebimento teste': 200 });
    assert.deepEqual(await balances('2026-11-06'), { 'Central teste': null, 'Recebimento teste': null });
    // Só uma conta é o caixa central.
    assert.equal((await repo.listAccounts('2026-11-07')).filter((a) => a.is_central).length, 1);

    await repo.createMovement({ account_id: receiving, transaction_type: 'in', amount: 150.5, date: '2026-11-08', category: 'Recebimento avulso', description: null }, user);
    await repo.createMovement({ account_id: central, transaction_type: 'out', amount: 30, date: '2026-11-09', category: 'Tarifa bancária', description: 'TED' }, user);
    const transfer = await repo.createTransfer({ from_account_id: receiving, to_account_id: central, amount: 300, date: '2026-11-09', description: null }, user);

    assert.deepEqual(await balances('2026-11-08'), { 'Central teste': 1000, 'Recebimento teste': 350.5 });
    // Transferência muda as contas, mas não o total.
    assert.deepEqual(await balances('2026-11-09'), { 'Central teste': 1270, 'Recebimento teste': 50.5 });

    const statement = await repo.statement({ accountId: central, startDate: '2026-11-09', endDate: '2026-11-30' });
    assert.equal(statement.balance_before, 1000);
    assert.deepEqual(
      statement.transactions.map((t) => [t.date, t.transaction_type, t.amount, t.category, t.counterpart_account]),
      [
        ['2026-11-09', 'out', 30, 'Tarifa bancária', null],
        ['2026-11-09', 'in', 300, 'transfer', 'Recebimento teste'],
      ],
    );
    assert.equal(statement.transactions[0].user_email, 'caixa@teste.local');

    // Lançamento de pagamento a parceiro não sai por aqui.
    const { rows: linked } = await db.query<{ id: number }>(
      `insert into finance.transactions (account_id, transaction_type, amount, category, reference_type, reference_id, occurred_at)
       values ($1, 'out', 10, 'partner_payment', 'partner_payment', 1, '2026-11-09T15:00:00Z') returning id::int`,
      [central],
    );
    assert.equal(await repo.deleteTransaction(linked[0].id, user), 'linked');
    await db.query('delete from finance.transactions where id = $1', [linked[0].id]);

    // Remover uma ponta da transferência remove as duas.
    const transferRow = statement.transactions.find((t) => t.transfer_id === transfer)!;
    assert.equal(await repo.deleteTransaction(transferRow.id, user), 'deleted');
    assert.deepEqual(await balances('2026-11-09'), { 'Central teste': 970, 'Recebimento teste': 350.5 });
    assert.equal(await repo.deleteTransaction(transferRow.id, user), 'not_found');

    // Editar conta: saldo inicial novo vale para todo o histórico.
    assert.equal(await repo.updateAccount(receiving, { ...base, name: 'Recebimento teste', is_central: false, opening_balance: 0, opening_date: '2026-11-07' }, user), true);
    assert.equal((await balances('2026-11-09'))['Recebimento teste'], 150.5);

    const { rows: log } = await db.query(
      `select action, entity from hub.audit_log where area = 'accounts' and user_id = $1 order by id`,
      [user],
    );
    assert.deepEqual(log.map((row) => `${row.action}:${row.entity}`), [
      'create:account', 'create:account', 'create:transaction', 'create:transaction', 'create:transfer', 'delete:transfer', 'edit:account',
    ]);
  } finally {
    await db.query('rollback');
    db.release();
  }
});
