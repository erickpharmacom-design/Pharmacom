import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgAuthRepository } from '../src/auth/auth.repository.js';

type Handler = (sql: string, params: unknown[]) => unknown[] | Error;

function fakeDb(handler: Handler) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      const result = handler(sql, params);
      if (result instanceof Error) throw result;
      return { rows: result };
    },
  };
}

const client = { ip: '203.0.113.7', userAgent: 'test-agent' };
const row = {
  session_id: 's-1',
  user_id: 'u-1',
  access_token: 'access-abc',
  refresh_token: 'refresh-def',
  expires_at: new Date('2026-10-06T20:00:00Z'),
};
const session = { ...row, expires_at: '2026-10-06T20:00:00.000Z' };
const pgError = (message: string, code: string) => Object.assign(new Error(message), { code });

test('login chama login_user com email, senha, ip e user-agent', async () => {
  const db = fakeDb(() => [{ success: true, message: 'login successful', ...row }]);
  const outcome = await createPgAuthRepository(db as never).login('A@B.com', 'senha', client);

  assert.equal(db.calls[0].sql, 'select * from sessions_hub.login_user($1, $2, $3::inet, $4)');
  assert.deepEqual(db.calls[0].params, ['A@B.com', 'senha', '203.0.113.7', 'test-agent']);
  assert.deepEqual(outcome, { ok: true, message: 'login successful', session });
});

test('login devolve o motivo da recusa do banco', async () => {
  const db = fakeDb(() => [
    { success: false, message: 'user is inactive', session_id: null, user_id: 'u-1', access_token: null, refresh_token: null, expires_at: null },
  ]);
  const outcome = await createPgAuthRepository(db as never).login('a@b.com', 'x', client);
  assert.deepEqual(outcome, { ok: false, reason: 'user is inactive' });
});

test('login sem linha de retorno vira credencial inválida', async () => {
  const db = fakeDb(() => []);
  const outcome = await createPgAuthRepository(db as never).login('a@b.com', 'x', client);
  assert.deepEqual(outcome, { ok: false, reason: 'invalid credentials' });
});

test('refresh chama refresh_session e devolve a sessão nova', async () => {
  const db = fakeDb(() => [row]);
  const result = await createPgAuthRepository(db as never).refresh('refresh-old', client);

  assert.equal(db.calls[0].sql, 'select * from sessions_hub.refresh_session($1, $2::inet, $3)');
  assert.deepEqual(db.calls[0].params, ['refresh-old', '203.0.113.7', 'test-agent']);
  assert.deepEqual(result, session);
});

test('refresh devolve null quando o banco recusa o token (P0001)', async () => {
  const db = fakeDb(() => pgError('invalid refresh token', 'P0001'));
  assert.equal(await createPgAuthRepository(db as never).refresh('x', client), null);
});

test('refresh propaga erros de infraestrutura', async () => {
  const db = fakeDb(() => pgError('connection terminated', '08006'));
  await assert.rejects(createPgAuthRepository(db as never).refresh('x', client), /connection terminated/);
});

test('logout devolve o boolean do banco', async () => {
  const revoked = fakeDb(() => [{ revoked: true }]);
  assert.equal(await createPgAuthRepository(revoked as never).logout('tok'), true);
  assert.equal(revoked.calls[0].sql, 'select sessions_hub.logout($1) as revoked');
  assert.deepEqual(revoked.calls[0].params, ['tok']);

  const notFound = fakeDb(() => [{ revoked: false }]);
  assert.equal(await createPgAuthRepository(notFound as never).logout('tok'), false);
});

test('ping executa select 1', async () => {
  const db = fakeDb(() => [{ '?column?': 1 }]);
  await createPgAuthRepository(db as never).ping();
  assert.equal(db.calls[0].sql, 'select 1');
});

test('validate chama validate_session e devolve usuário e expiração', async () => {
  const db = fakeDb(() => [{ session_id: 's-1', user_id: 'u-1', expires_at: new Date('2026-10-08T12:00:00Z') }]);
  const session = await createPgAuthRepository(db as never).validate('tok');

  assert.equal(db.calls[0].sql, 'select user_id, expires_at from sessions_hub.validate_session($1)');
  assert.deepEqual(db.calls[0].params, ['tok']);
  assert.deepEqual(session, { userId: 'u-1', expiresAt: '2026-10-08T12:00:00.000Z' });
});

test('validate devolve null para sessão inválida ou expirada (P0001)', async () => {
  const db = fakeDb(() => pgError('invalid or expired session', 'P0001'));
  assert.equal(await createPgAuthRepository(db as never).validate('tok'), null);
});

test('validate propaga erros de infraestrutura', async () => {
  const db = fakeDb(() => pgError('connection terminated', '08006'));
  await assert.rejects(createPgAuthRepository(db as never).validate('tok'), /connection terminated/);
});
