import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgAlertReads, SEED_SIGNATURE, type AlertReads } from '../src/alerts/alert-reads.js';
import { buildApp } from '../src/app.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN, SESSION } from './helpers.js';

function setup(reads: Partial<AlertReads> = {}) {
  const marked: Array<[string, string[]]> = [];
  const alertReads: AlertReads = {
    list: async () => ({ signatures: ['stock-out:3'], seeded: true }),
    mark: async (userId, signatures) => {
      marked.push([userId, signatures]);
    },
    ...reads,
  };
  const app = buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    alertReads,
  });
  return { app, marked };
}

const post = async (app: ReturnType<typeof setup>['app'], url: string, payload: unknown = {}, headers = AUTH_HEADERS) =>
  (await app).inject({ method: 'POST', url: `/website${url}`, headers, payload: payload as object });

test('leituras do sino exigem login', async () => {
  const { app, marked } = setup();
  assert.equal((await post(app, '/alerts/get_reads', {}, HEADERS)).statusCode, 401);
  assert.equal((await post(app, '/alerts/mark_read', { signatures: ['a'] }, HEADERS)).statusCode, 401);
  assert.equal(marked.length, 0);
});

test('lista as leituras do usuário da sessão', async () => {
  let asked: string | null = null;
  const { app } = setup({ list: async (userId) => ((asked = userId), { signatures: ['stock-out:3'], seeded: true }) });
  const response = await post(app, '/alerts/get_reads');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { success: true, signatures: ['stock-out:3'], seeded: true });
  assert.equal(asked, SESSION.user_id);
});

test('marca como lido para o usuário da sessão, nunca o do corpo', async () => {
  const { app, marked } = setup();
  const response = await post(app, '/alerts/mark_read', { signatures: ['stock-out:3', 'balance-low:80'], user_id: 'outro' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(marked, [[SESSION.user_id, ['stock-out:3', 'balance-low:80']]]);
});

test('recusa lista vazia, grande demais ou assinatura inválida', async () => {
  const { app, marked } = setup();
  assert.equal((await post(app, '/alerts/mark_read', { signatures: [] })).statusCode, 400);
  assert.equal((await post(app, '/alerts/mark_read', { signatures: Array.from({ length: 51 }, (_, i) => `a${i}`) })).statusCode, 400);
  assert.equal((await post(app, '/alerts/mark_read', { signatures: ['x'.repeat(201)] })).statusCode, 400);
  assert.equal((await post(app, '/alerts/mark_read', {})).statusCode, 400);
  assert.equal(marked.length, 0);
});

test('repositório separa a marca da primeira leitura das assinaturas', async () => {
  const db = { query: async () => ({ rows: [{ signature: SEED_SIGNATURE }, { signature: 'stock-min:2' }] }) };
  assert.deepEqual(await createPgAlertReads(db as never).list('u1'), { signatures: ['stock-min:2'], seeded: true });
  const empty = { query: async () => ({ rows: [] }) };
  assert.deepEqual(await createPgAlertReads(empty as never).list('u1'), { signatures: [], seeded: false });
});

test('repositório grava sem repetir e limpa leituras antigas', async () => {
  const calls: Array<[string, unknown[]]> = [];
  const db = { query: async (sql: string, params: unknown[]) => (calls.push([sql.trim().split(/\s+/)[0], params]), { rows: [] }) };
  const reads = createPgAlertReads(db as never);
  await reads.mark('u1', ['a', 'a', 'b']);
  assert.deepEqual(calls.map(([kind]) => kind), ['insert', 'delete']);
  assert.deepEqual(calls[0][1], ['u1', ['a', 'b']]);
  await reads.mark('u1', []);
  assert.equal(calls.length, 2);
});
