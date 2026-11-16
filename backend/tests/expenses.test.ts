import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { addMonths, buildBudget, dueDateIn, expenseStatus, finalDueDate, lastSeq, pendingOccurrences, type RecurrenceSchedule } from '../src/finance/expenses.js';
import type { ExpenseRow, ExpensesRepository } from '../src/finance/expenses.repository.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

const schedule = (overrides: Partial<RecurrenceSchedule>): RecurrenceSchedule => ({
  kind: 'monthly',
  start_month: '2026-11',
  interval_months: 1,
  due_day: 5,
  installments: null,
  end_month: null,
  ...overrides,
});

test('meses e vencimento: virada de ano e dia 31 em fevereiro', () => {
  assert.equal(addMonths('2026-11', 3), '2027-02');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(dueDateIn('2027-02', 31), '2027-02-28');
  assert.equal(dueDateIn('2028-02', 30), '2028-02-29');
});

test('aluguel (fixa mensal) aparece nos próximos 6 meses e renova sozinho', () => {
  const rent = schedule({ due_day: 10 });
  const first = pendingOccurrences(rent, 0, '2026-11');
  assert.deepEqual(first.map((item) => item.month), ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']);
  assert.equal(first[0].due_date, '2026-11-10');
  // Um mês depois, só o mês novo do horizonte.
  assert.deepEqual(pendingOccurrences(rent, 7, '2026-12').map((item) => [item.seq, item.month]), [[8, '2027-06']]);
  assert.equal(lastSeq(rent), null);
});

test('parcelada em 12x gera as 12 parcelas e para na 12ª', () => {
  const equipment = schedule({ kind: 'installments', installments: 12, start_month: '2026-12', due_day: 15 });
  const all = pendingOccurrences(equipment, 0, '2026-11');
  assert.equal(all.length, 12);
  assert.equal(all[11].month, '2027-11');
  assert.equal(finalDueDate(equipment), '2027-11-15');
  assert.deepEqual(pendingOccurrences(equipment, 12, '2027-12'), []);
});

test('periódica (anual) e fim informado', () => {
  const license = schedule({ kind: 'periodic', interval_months: 12, start_month: '2026-03' });
  assert.deepEqual(pendingOccurrences(license, 0, '2026-11').map((item) => item.month), ['2026-03', '2027-03']);
  const until = schedule({ end_month: '2027-01' });
  assert.equal(lastSeq(until), 3);
  assert.deepEqual(pendingOccurrences(until, 0, '2026-11').map((item) => item.month), ['2026-11', '2026-12', '2027-01']);
  // Fim antes do início: nada.
  assert.equal(lastSeq(schedule({ end_month: '2026-10' })), 0);
});

test('situação: paga cobre o valor; vencida só depois do vencimento', () => {
  assert.equal(expenseStatus(100, 100, '2026-11-01', '2026-11-08'), 'paid');
  assert.equal(expenseStatus(100, 40, '2026-11-07', '2026-11-08'), 'overdue');
  assert.equal(expenseStatus(100, 0, '2026-11-08', '2026-11-08'), 'open');
});

test('orçamento: saldo, execução e estouro', () => {
  const { lines, totals } = buildBudget([
    { category: 'marketing', budgeted: 1000, realized: 1200, committed: 0 },
    { category: 'administrative', budgeted: 5000, realized: 3000, committed: 2500 },
    { category: 'taxes', budgeted: null, realized: 800, committed: 0 },
  ]);
  const marketing = lines.find((line) => line.category === 'marketing')!;
  assert.equal(marketing.execution_pct, 120);
  assert.equal(marketing.over_budget, true);
  const admin = lines.find((line) => line.category === 'administrative')!;
  assert.deepEqual([admin.balance, admin.execution_pct, admin.over_budget, admin.over_with_committed], [-500, 60, false, true]);
  const taxes = lines.find((line) => line.category === 'taxes')!;
  assert.deepEqual([taxes.balance, taxes.execution_pct, taxes.over_budget], [null, null, false]);
  assert.equal(lines.length, 8);
  assert.equal(totals.budgeted, 6000);
  assert.equal(totals.realized, 5000);
});

// ── Rotas ─────────────────────────────────────────────────────────────────────

const expense = (overrides: Partial<ExpenseRow>): ExpenseRow => ({
  source: 'expense',
  id: 5,
  description: 'Aluguel',
  category: 'administrative',
  subcategory_id: null,
  amount: 3000,
  competence_month: '2026-11',
  due_date: '2026-11-05',
  counterparty: null,
  account_id: null,
  account_name: null,
  cost_type: 'fixed',
  is_acquisition_cost: false,
  notes: null,
  recurrence_id: null,
  recurrence_seq: null,
  recurrence_kind: null,
  recurrence_total: null,
  is_estimate: false,
  paid_amount: 1000,
  last_paid_on: '2026-11-05',
  attachments_count: 0,
  partner_id: null,
  created_by_email: null,
  purchase_order_id: null,
  ...overrides,
});

function makeExpensesRepo() {
  const calls: Array<[string, unknown[]]> = [];
  const track = <T>(name: string, result: T) => async (...args: unknown[]) => {
    calls.push([name, args]);
    return result;
  };
  const repo: ExpensesRepository = {
    ensureRecurrences: track('ensureRecurrences', 0),
    listExpenses: track('listExpenses', [expense({}), expense({ id: 6, paid_amount: 0, due_date: '2026-11-20' })]),
    getExpense: async (id: number) => (id === 5 ? { expense: expense({}), payments: [], attachments: [] } : null),
    createExpense: track('createExpense', 9),
    updateExpense: track('updateExpense', 'updated' as const),
    deleteExpense: track('deleteExpense', 'deleted' as const),
    payExpense: track('payExpense', 31),
    undoPayment: track('undoPayment', 'deleted' as const),
    addAttachment: track('addAttachment', 3),
    countAttachments: track('countAttachments', 0),
    getAttachment: track('getAttachment', { file_name: 'nota.pdf', content_type: 'application/pdf', content: Buffer.from('pdf') }),
    deleteAttachment: track('deleteAttachment', true),
    listRecurrences: track('listRecurrences', []),
    createRecurrence: track('createRecurrence', 4),
    updateRecurrence: track('updateRecurrence', 'updated' as const),
    endRecurrence: track('endRecurrence', 2),
    paymentAccounts: track('paymentAccounts', [
      { id: 1, name: 'Mercado Pago', is_active: true, is_central: true, opening_date: '2026-11-07' },
      { id: 2, name: 'Antiga', is_active: false, is_central: false, opening_date: '2026-01-01' },
    ]),
    budget: track('budget', { rows: [{ category: 'marketing', budgeted: 100, realized: 150, committed: 0 }], previous: { marketing: 90 } }),
    saveBudget: track('saveBudget', undefined),
    overdueSummary: track('overdueSummary', { count: 2, total: 450 }),
    listCategories: track('listCategories', [
      { id: 7, name: 'Combustível', group_key: 'operational' as const, is_active: true, usage_count: 3 },
      { id: 8, name: 'Antiga', group_key: 'marketing' as const, is_active: false, usage_count: 0 },
    ]),
    createCategory: track('createCategory', { id: 11 }),
    updateCategory: track('updateCategory', 'updated' as const),
    deleteCategory: track('deleteCategory', 'deleted' as const),
  };
  return { repo, calls };
}

async function setup() {
  const expenses = makeExpensesRepo();
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    expensesRepo: expenses.repo,
  });
  const post = (url: string, payload: object = {}) => app.inject({ method: 'POST', url: `/website/finance/${url}`, headers: AUTH_HEADERS, payload });
  return { app, post, calls: expenses.calls };
}

const base = {
  description: ' Google Ads ',
  category: 'marketing',
  amount: 250.555,
  competence_month: '2026-11',
  due_date: '2026-11-10',
  cost_type: 'variable',
  is_acquisition_cost: true,
  counterparty: '  ',
};

test('lançar despesa: limpa campos e custo de aquisição só em Marketing', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('create_expense', { ...base, category: 'outra' })).statusCode, 400);
  assert.equal((await post('create_expense', { ...base, competence_month: '2026-13' })).statusCode, 400);
  assert.equal((await post('create_expense', base)).statusCode, 200);
  assert.equal((await post('create_expense', { ...base, category: 'administrative' })).statusCode, 200);
  const created = calls.filter(([name]) => name === 'createExpense').map(([, [input]]) => input as Record<string, unknown>);
  assert.equal(created[0].description, 'Google Ads');
  assert.equal(created[0].amount, 250.56);
  assert.equal(created[0].counterparty, null);
  assert.equal(created[0].is_acquisition_cost, true);
  assert.equal(created[1].is_acquisition_cost, false);
  assert.equal(calls.some(([name]) => name === 'payExpense'), false);
  await app.close();
});

test('lançar já paga: baixa do valor todo; recusa conta desativada', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('create_expense', { ...base, payment: { account_id: 2, date: '2026-11-07' } })).statusCode, 400);
  assert.equal(calls.some(([name]) => name === 'createExpense'), false);
  assert.equal((await post('create_expense', { ...base, payment: { account_id: 1, date: '2026-11-07' } })).statusCode, 200);
  const [, [payment]] = calls.find(([name]) => name === 'payExpense')!;
  assert.deepEqual(payment, { expense_id: 9, account_id: 1, amount: 250.56, date: '2026-11-07' });
  await app.close();
});

test('pagar: parcial até o que falta, sem data futura nem antes da abertura', async () => {
  const { app, post, calls } = await setup();
  const pay = { expense_id: 5, account_id: 1, amount: 500, date: '2026-11-07' };
  assert.equal((await post('pay_expense', { ...pay, amount: 2000.01 })).statusCode, 400);
  assert.equal((await post('pay_expense', { ...pay, date: '2099-01-01' })).statusCode, 400);
  const early = await post('pay_expense', { ...pay, date: '2026-11-01' });
  assert.match(early.json().message, /começa em 07\/11\/2026/);
  assert.equal((await post('pay_expense', { ...pay, expense_id: 99 })).statusCode, 404);
  const ok = await post('pay_expense', pay);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().transaction_id, 31);
  assert.equal(calls.filter(([name]) => name === 'payExpense').length, 1);
  await app.close();
});

test('lista: renova recorrências e devolve a situação de cada despesa', async () => {
  const { app, post, calls } = await setup();
  const res = await post('list_expenses', { start_date: '2026-11-01', end_date: '2026-11-30' });
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0][0], 'ensureRecurrences');
  assert.equal(res.json().expenses.length, 2);
  assert.ok(['open', 'overdue'].includes(res.json().expenses[0].status));
  assert.equal(res.json().accounts.length, 2);
  assert.equal((await post('list_expenses', { start_date: '2026-12-01', end_date: '2026-11-01' })).statusCode, 400);
  await app.close();
});

test('anexo: só PDF, imagem ou XML, até 5 MB', async () => {
  const { app, post, calls } = await setup();
  const file = { expense_id: 5, file_name: '../nota fiscal.pdf', content_type: 'application/pdf', content_base64: Buffer.from('%PDF-1.4').toString('base64') };
  assert.equal((await post('upload_expense_attachment', { ...file, content_type: 'application/x-msdownload' })).statusCode, 400);
  const big = Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64');
  assert.equal((await post('upload_expense_attachment', { ...file, content_base64: big })).statusCode, 400);
  assert.equal((await post('upload_expense_attachment', file)).statusCode, 200);
  const [, [input]] = calls.find(([name]) => name === 'addAttachment')!;
  assert.equal((input as { file_name: string }).file_name, '.._nota fiscal.pdf');
  const download = await post('download_expense_attachment', { id: 3 });
  assert.equal(Buffer.from(download.json().content_base64, 'base64').toString(), 'pdf');
  await app.close();
});

test('recorrência: parcelada exige parcelas; fim antes do início é recusado', async () => {
  const { app, post, calls } = await setup();
  const rec = { description: 'Equipamento', category: 'operational', kind: 'installments', amount: 500, due_day: 15, start_month: '2026-12', cost_type: 'fixed' };
  assert.equal((await post('create_recurrence', rec)).statusCode, 400);
  assert.equal((await post('create_recurrence', { ...rec, kind: 'monthly', end_month: '2026-10' })).statusCode, 400);
  assert.equal((await post('create_recurrence', { ...rec, installments: 12, end_month: '2026-10' })).statusCode, 200);
  const [, [input]] = calls.find(([name]) => name === 'createRecurrence')!;
  // Parcelada ignora o fim informado (o fim é a última parcela) e o intervalo é mensal.
  assert.deepEqual([(input as Record<string, unknown>).end_month, (input as Record<string, unknown>).interval_months], [null, 1]);
  assert.equal(calls.filter(([name]) => name === 'ensureRecurrences').length, 1);
  await app.close();
});

test('orçamento: monta linhas e recusa categoria repetida', async () => {
  const { app, post } = await setup();
  const res = await post('get_budget', { month: '2026-11' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().lines.find((line: { category: string }) => line.category === 'marketing').over_budget, true);
  assert.deepEqual(res.json().previous, { marketing: 90 });
  const items = [{ category: 'marketing', amount: 10 }, { category: 'marketing', amount: null }];
  assert.equal((await post('save_budget', { month: '2026-11', items })).statusCode, 400);
  assert.equal((await post('save_budget', { month: '2026-11', items: items.slice(0, 1) })).statusCode, 200);
  await app.close();
});

test('categoria cadastrada define o grupo da despesa e o custo de aquisição acompanha', async () => {
  const { app, post, calls } = await setup();
  // Categoria 7 é do grupo Operacional: vale o grupo dela, não o que veio no corpo.
  assert.equal((await post('create_expense', { ...base, category: 'marketing', subcategory_id: 7 })).statusCode, 200);
  const created = calls.filter(([name]) => name === 'createExpense').map(([, [input]]) => input as Record<string, unknown>);
  assert.equal(created[0].category, 'operational');
  assert.equal(created[0].subcategory_id, 7);
  assert.equal(created[0].is_acquisition_cost, false);
  // Inexistente e desativada (só ao lançar; ao editar, a despesa antiga segue salvando).
  assert.equal((await post('create_expense', { ...base, subcategory_id: 99 })).statusCode, 400);
  assert.equal((await post('create_expense', { ...base, subcategory_id: 8 })).statusCode, 400);
  assert.equal((await post('update_expense', { ...base, id: 5, subcategory_id: 8 })).statusCode, 200);
  // Sem categoria cadastrada: segue o grupo enviado, como antes.
  assert.equal((await post('create_expense', base)).statusCode, 200);
  const last = calls.filter(([name]) => name === 'createExpense').map(([, [input]]) => input as Record<string, unknown>).at(-1)!;
  assert.deepEqual([last.category, last.subcategory_id, last.is_acquisition_cost], ['marketing', null, true]);
  await app.close();
});

test('cadastro de categorias: nome vazio, nome de categoria fixa e resultados do repositório', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('list_expense_categories')).statusCode, 200);
  assert.equal((await post('create_expense_category', { name: '   ', group_key: 'operational' })).statusCode, 400);
  assert.equal((await post('create_expense_category', { name: 'Marketing', group_key: 'operational' })).statusCode, 400);
  assert.equal((await post('create_expense_category', { name: 'x', group_key: 'inventário' })).statusCode, 400);
  const ok = await post('create_expense_category', { name: '  Combustível 2  ', group_key: 'operational' });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(calls.find(([name]) => name === 'createCategory')![1][0], { name: 'Combustível 2', group_key: 'operational' });
  assert.equal((await post('update_expense_category', { id: 7, name: 'Gasolina', group_key: 'operational', is_active: false })).statusCode, 200);
  assert.equal((await post('delete_expense_category', { id: 7 })).statusCode, 200);
  await app.close();
});
