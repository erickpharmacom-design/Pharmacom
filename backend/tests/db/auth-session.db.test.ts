import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgAuthRepository, type SessionTokens } from '../../src/auth/auth.repository.js';

// Contra as funções REAIS de produção carregadas no Postgres do Docker. Nunca roda contra produção.
// Regra (migration 20261028000400): acesso vale 7 dias; o refresh renova até 30 dias do login.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

const client = { ip: '127.0.0.1', userAgent: 'teste' };
const email = 'sessao@teste.local';
const password = 'senha-forte-123';
const DAY_MS = 24 * 60 * 60 * 1000;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());

beforeEach(async () => {
  if (!url) return;
  await pool.query('delete from sessions_hub.users where email = $1', [email]);
  await pool.query('select sessions_hub.create_user($1, $2)', [email, password]);
});

const login = async (): Promise<SessionTokens> => {
  const outcome = await createPgAuthRepository(pool).login(email, password, client);
  assert.equal(outcome.ok, true);
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.session;
};

const daysFromNow = (iso: string) => (new Date(iso).getTime() - Date.now()) / DAY_MS;

// Simula o tempo passando: move o login e os vencimentos da sessão para trás.
const ageSession = (sessionId: string, sql: string) =>
  pool.query(`update sessions_hub.sessions set ${sql} where id = $1`, [sessionId]);

test('login dá acesso por 7 dias e sessão com limite de 30 dias', { skip }, async () => {
  const session = await login();
  assert.ok(Math.abs(daysFromNow(session.expires_at) - 7) < 0.01);

  const { rows } = await pool.query('select refresh_expires_at from sessions_hub.sessions where id = $1', [
    session.session_id,
  ]);
  assert.ok(Math.abs(daysFromNow(rows[0].refresh_expires_at) - 30) < 0.01);
});

test('renova com o refresh token e invalida o token antigo', { skip }, async () => {
  const auth = createPgAuthRepository(pool);
  const session = await login();

  // Antes da migration, isto falhava com 'column reference "expires_at" is ambiguous'.
  const renewed = await auth.refresh(session.refresh_token, client);
  assert.ok(renewed);
  assert.notEqual(renewed.access_token, session.access_token);
  assert.notEqual(renewed.refresh_token, session.refresh_token);
  assert.ok(Math.abs(daysFromNow(renewed.expires_at) - 7) < 0.01);
  assert.ok((await auth.validate(renewed.access_token))?.userId);

  assert.equal(await auth.refresh(session.refresh_token, client), null);
  assert.equal(await auth.validate(session.access_token), null);
});

test('renova mesmo com o acesso vencido, dentro dos 30 dias', { skip }, async () => {
  const auth = createPgAuthRepository(pool);
  const session = await login();
  await ageSession(session.session_id, `created_at = now() - interval '10 days', expires_at = now() - interval '3 days',
    refresh_expires_at = now() + interval '20 days'`);

  assert.equal(await auth.validate(session.access_token), null);
  const renewed = await auth.refresh(session.refresh_token, client);
  assert.ok(renewed);
  assert.ok((await auth.validate(renewed.access_token))?.userId);
});

test('a renovação não passa do limite de 30 dias do login', { skip }, async () => {
  const auth = createPgAuthRepository(pool);
  const session = await login();
  await ageSession(session.session_id, `created_at = now() - interval '28 days',
    refresh_expires_at = now() + interval '2 days'`);

  const renewed = await auth.refresh(session.refresh_token, client);
  assert.ok(renewed);
  assert.ok(Math.abs(daysFromNow(renewed.expires_at) - 2) < 0.01);
});

test('depois de 30 dias do login, pede login de novo', { skip }, async () => {
  const auth = createPgAuthRepository(pool);
  const session = await login();
  await ageSession(session.session_id, `created_at = now() - interval '31 days', expires_at = now() - interval '1 day',
    refresh_expires_at = now() - interval '1 day'`);

  assert.equal(await auth.refresh(session.refresh_token, client), null);
  assert.equal(await auth.validate(session.access_token), null);
});
