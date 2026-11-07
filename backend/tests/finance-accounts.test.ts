import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { Account, AccountsRepository } from '../src/finance/accounts.repository.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

const account = (overrides: Partial<Account>): Account => ({
  id: 1,
  name: 'Mercado Pago',
  account_type: 'wallet',
  is_central: true,
  is_active: true,
  notes: null,
  opening_balance: 40683.02,
  opening_date: '2026-11-07',
  balance: 40683.02,
  total_in: 0,
  total_out: 0,
  last_movement: null,
  ...overrides,
});

function makeAccountsRepo(deleteResult: 'deleted' | 'not_found' | 'linked' = 'deleted') {
  const calls: Array<[string, unknown[]]> = [];
  const track = <T>(name: string, result: T) => async (...args: unknown[]) => {
    calls.push([name, args]);
    return result;
  };
  const repo: AccountsRepository = {
    listAccounts: track('listAccounts', [
      account({}),
      account({ id: 2, name: 'PicPay', is_central: false, opening_balance: 0, balance: 120 }),
      account({ id: 3, name: 'Antiga', is_active: false, balance: 999 }),
    ]),
    createAccount: track('createAccount', 9),
    updateAccount: track('updateAccount', true),
    statement: track('statement', { balance_before: 100, transactions: [] }),
    createMovement: track('createMovement', 11),
    createTransfer: track('createTransfer', 'uuid-1'),
    deleteTransaction: track('deleteTransaction', deleteResult),
  };
  return { repo, calls };
}

// Sem accessRepo: aqui só as regras das rotas (o guard tem os testes dele).
async function setup(deleteResult?: 'deleted' | 'not_found' | 'linked') {
  const accounts = makeAccountsRepo(deleteResult);
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    accountsRepo: accounts.repo,
  });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url: `/website/finance/${url}`, headers: AUTH_HEADERS, payload });
  return { app, post, calls: accounts.calls };
}

test('lista contas e soma só as ativas no total', async () => {
  const { app, post } = await setup();
  const res = await post('list_accounts', { date: '2026-11-08' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().total, 40803.02);
  assert.equal(res.json().date, '2026-11-08');
  await app.close();
});

test('lançamento: valor em centavos, recusa data futura, antes da abertura e conta desativada', async () => {
  const { app, post, calls } = await setup();
  const base = { account_id: 1, transaction_type: 'in', amount: 10.005, category: ' Aporte ', description: '  ' };
  assert.equal((await post('create_movement', { ...base, date: '2099-01-01' })).statusCode, 400);
  const early = await post('create_movement', { ...base, date: '2026-11-06' });
  assert.equal(early.statusCode, 400);
  assert.match(early.json().message, /começa em 07\/11\/2026/);
  assert.equal((await post('create_movement', { ...base, account_id: 3, date: '2026-11-07' })).statusCode, 400);
  assert.equal((await post('create_movement', { ...base, amount: 0, date: '2026-11-07' })).statusCode, 400);
  const ok = await post('create_movement', { ...base, date: '2026-11-07' });
  assert.equal(ok.statusCode, 200);
  const [, [input, user]] = calls.find(([name]) => name === 'createMovement')!;
  assert.deepEqual(input, { account_id: 1, transaction_type: 'in', amount: 10.01, date: '2026-11-07', category: 'Aporte', description: null });
  assert.equal(user, 'user-1');
  await app.close();
});

test('transferência: contas diferentes e ativas', async () => {
  const { app, post, calls } = await setup();
  assert.equal((await post('create_transfer', { from_account_id: 2, to_account_id: 2, amount: 50, date: '2026-11-07' })).statusCode, 400);
  assert.equal((await post('create_transfer', { from_account_id: 3, to_account_id: 1, amount: 50, date: '2026-11-07' })).statusCode, 400);
  const ok = await post('create_transfer', { from_account_id: 2, to_account_id: 1, amount: 50, date: '2026-11-07' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().transfer_id, 'uuid-1');
  assert.equal(calls.filter(([name]) => name === 'createTransfer').length, 1);
  await app.close();
});

test('remover: pagamento a parceiro não sai por aqui; inexistente dá 404', async () => {
  for (const [result, status] of [['linked', 400], ['not_found', 404], ['deleted', 200]] as const) {
    const { app, post } = await setup(result);
    assert.equal((await post('delete_transaction', { id: 5 })).statusCode, status);
    await app.close();
  }
});

test('extrato exige período válido; conta: nome e data de abertura obrigatórios', async () => {
  const { app, post } = await setup();
  assert.equal((await post('get_statement', { start_date: '2026-11-30', end_date: '2026-11-01' })).statusCode, 400);
  assert.equal((await post('get_statement', { account_id: 1, start_date: '2026-11-01', end_date: '2026-11-30' })).json().balance_before, 100);
  assert.equal((await post('create_account', { name: '', account_type: 'wallet', opening_balance: 0, opening_date: '2026-11-07' })).statusCode, 400);
  assert.equal((await post('create_account', { name: 'Nubank', account_type: 'bank', opening_balance: 10, opening_date: '2026-11-07' })).statusCode, 200);
  await app.close();
});
