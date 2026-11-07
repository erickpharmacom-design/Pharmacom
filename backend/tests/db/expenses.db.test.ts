import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgAccountsRepository } from '../../src/finance/accounts.repository.js';
import { createPgExpensesRepository } from '../../src/finance/expenses.repository.js';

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

test('despesas: pagamento parcial no caixa, recorrências, anexo e orçamento', { skip }, async () => {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await db.query('delete from finance.budgets; delete from finance.expenses; delete from finance.expense_recurrences');
    const repo = createPgExpensesRepository(db);
    const accounts = createPgAccountsRepository(db);
    const { rows: users } = await db.query<{ id: string }>(
      `insert into sessions_hub.users (email, password_hash) values ('despesas@teste.local', 'x') returning id`,
    );
    const user = users[0].id;
    const account = await accounts.createAccount(
      { name: 'Conta despesas', account_type: 'wallet', is_central: false, is_active: true, notes: null, opening_balance: 5000, opening_date: '2026-11-01' },
      user,
    );
    const base = {
      counterparty: null, account_id: account, cost_type: 'variable' as const, is_acquisition_cost: false, notes: null,
    };

    // Lançar e pagar em duas vezes: a saída aparece no extrato e baixa o saldo.
    const energy = await repo.createExpense(
      { ...base, description: 'Energia', category: 'operational', amount: 300, competence_month: '2026-11', due_date: '2026-11-05' },
      user,
    );
    await repo.payExpense({ expense_id: energy, account_id: account, amount: 100, date: '2026-11-05' }, user);
    let detail = (await repo.getExpense(energy))!;
    assert.deepEqual([detail.expense.paid_amount, detail.payments.length], [100, 1]);
    assert.equal(await repo.updateExpense(energy, { ...base, description: 'Energia', category: 'operational', amount: 50, competence_month: '2026-11', due_date: '2026-11-05' }, user), 'below_paid');
    assert.equal(await repo.deleteExpense(energy, user), 'has_payments');
    await repo.payExpense({ expense_id: energy, account_id: account, amount: 200, date: '2026-11-06' }, user);
    const statement = await accounts.statement({ accountId: account, startDate: '2026-11-01', endDate: '2026-11-30' });
    assert.deepEqual(statement.transactions.map((t) => [t.category, t.amount, t.reference_type]), [['expense', 100, 'expense'], ['expense', 200, 'expense']]);
    assert.equal((await accounts.listAccounts('2026-11-06')).find((a) => a.id === account)!.balance, 4700);
    // Pagamento de despesa não sai pela tela de Contas.
    assert.equal(await accounts.deleteTransaction(statement.transactions[0].id, user), 'linked');

    // Vencida em aberto entra na lista mesmo fora do período e no resumo do sino.
    const old = await repo.createExpense(
      { ...base, description: 'Contador', category: 'administrative', amount: 800, competence_month: '2026-10', due_date: '2026-10-10' },
      user,
    );
    const listed = await repo.listExpenses({ startDate: '2026-11-01', endDate: '2026-11-30', today: '2026-11-08' });
    assert.deepEqual(listed.filter((e) => e.source === 'expense').map((e) => [e.description, e.paid_amount]).sort(), [['Contador', 0], ['Energia', 300]]);
    assert.deepEqual(await repo.overdueSummary('2026-11-08'), { count: 1, total: 800 });

    // Anexo: guarda e devolve o mesmo conteúdo; some com a despesa.
    const attachment = await repo.addAttachment({ expense_id: old, file_name: 'nota.pdf', content_type: 'application/pdf', content: Buffer.from('%PDF') }, user);
    assert.equal((await repo.getAttachment(attachment))!.content.toString(), '%PDF');
    assert.equal(await repo.deleteExpense(old, user), 'deleted');
    assert.equal(await repo.getAttachment(attachment), null);

    // Aluguel fixo: 7 meses a partir do atual; renovação não duplica.
    const rent = await repo.createRecurrence(
      { ...base, description: 'Aluguel', category: 'administrative', kind: 'monthly', amount: 3000, due_day: 31, interval_months: 1,
        start_month: '2026-11', installments: null, end_month: null, cost_type: 'fixed' },
      user,
    );
    assert.equal(await repo.ensureRecurrences('2026-11'), 7);
    assert.equal(await repo.ensureRecurrences('2026-11'), 0);
    const rentRows = async () =>
      (await db.query<{ seq: number; due: string; amount: number }>(
        `select recurrence_seq as seq, to_char(due_date, 'YYYY-MM-DD') as due, amount::float8 as amount
           from finance.expenses where recurrence_id = $1 order by recurrence_seq`, [rent],
      )).rows;
    assert.deepEqual((await rentRows()).slice(0, 4).map((r) => r.due), ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28']);

    // Paga a de novembro; editar o valor só muda as futuras sem baixa.
    const november = (await db.query<{ id: number }>('select id::int from finance.expenses where recurrence_id = $1 and recurrence_seq = 1', [rent])).rows[0].id;
    await repo.payExpense({ expense_id: november, account_id: account, amount: 3000, date: '2026-11-08' }, user);
    const input = {
      ...base, description: 'Aluguel', category: 'administrative' as const, kind: 'monthly' as const, amount: 3200, due_day: 10,
      interval_months: 1, start_month: '2026-11', installments: null, end_month: null, cost_type: 'fixed' as const,
    };
    assert.equal(await repo.updateRecurrence(rent, input, user, '2026-11-08'), 'updated');
    const afterEdit = await rentRows();
    assert.deepEqual([afterEdit[0].amount, afterEdit[0].due], [3000, '2026-11-30']);
    assert.deepEqual([afterEdit[1].amount, afterEdit[1].due], [3200, '2026-12-10']);

    // Apagar uma gerada não faz ela voltar.
    await db.query('delete from finance.expenses where recurrence_id = $1 and recurrence_seq = 3', [rent]);
    await repo.ensureRecurrences('2026-11');
    assert.equal((await rentRows()).length, 6);

    // Fim antes do último pago é recusado; encerrar remove só as futuras sem baixa.
    assert.equal(await repo.updateRecurrence(rent, { ...input, end_month: '2026-10' }, user, '2026-11-08'), 'below_paid');
    assert.equal(await repo.endRecurrence(rent, user, '2026-11-08'), 5);
    assert.deepEqual((await rentRows()).map((r) => r.seq), [1]);

    // Parcelada em 12x: as 12 de uma vez; encurtar para 10 tira as 2 últimas.
    const equipment = await repo.createRecurrence(
      { ...base, description: 'Equipamento', category: 'operational', kind: 'installments', amount: 500, due_day: 15, interval_months: 1,
        start_month: '2026-12', installments: 12, end_month: null, cost_type: 'fixed' },
      user,
    );
    assert.equal(await repo.ensureRecurrences('2026-11'), 12);
    await repo.updateRecurrence(equipment, {
      ...base, description: 'Equipamento', category: 'operational', kind: 'installments', amount: 500, due_day: 15, interval_months: 1,
      start_month: '2026-12', installments: 10, end_month: null, cost_type: 'fixed',
    }, user, '2026-11-08');
    assert.equal(await repo.ensureRecurrences('2026-11'), 0);
    const recurrences = await repo.listRecurrences('2026-11-08');
    const eq = recurrences.find((r) => r.id === equipment)!;
    assert.deepEqual([eq.open_count, eq.next_due_date], [10, '2026-12-15']);

    // Orçamento: realizado (vencido ou pago) e comprometido (futuro em aberto) na competência.
    await repo.saveBudget('2026-11', [{ category: 'operational', amount: 250 }, { category: 'marketing', amount: 1000 }], user);
    await repo.createExpense(
      { ...base, description: 'Frete', category: 'operational', amount: 80, competence_month: '2026-11', due_date: '2026-11-25' },
      user,
    );
    const budget = await repo.budget('2026-11', '2026-11-08');
    const operational = budget.rows.find((r) => r.category === 'operational')!;
    assert.deepEqual([operational.budgeted, operational.realized, operational.committed], [250, 300, 80]);
    await repo.saveBudget('2026-12', [{ category: 'operational', amount: 100 }], user);
    assert.deepEqual((await repo.budget('2026-12', '2026-11-08')).previous, { operational: 250, marketing: 1000 });
    await repo.saveBudget('2026-11', [{ category: 'marketing', amount: null }], user);
    assert.equal((await repo.budget('2026-11', '2026-11-08')).rows.find((r) => r.category === 'marketing')?.budgeted ?? null, null);

    const { rows: audit } = await db.query<{ entity: string; action: string }>(
      `select entity, action from hub.audit_log where user_id = $1 and area in ('expenses', 'budget') order by id`, [user],
    );
    assert.ok(audit.some((row) => row.entity === 'expense_payment' && row.action === 'create'));
    assert.ok(audit.some((row) => row.entity === 'budget'));
  } finally {
    await db.query('rollback');
    db.release();
  }
});
