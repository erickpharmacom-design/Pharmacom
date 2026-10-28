import assert from 'node:assert/strict';
import test from 'node:test';
import { TOO_MANY_REQUESTS } from '../src/app.js';
import type { ClientInfo, LoginOutcome } from '../src/auth/auth.repository.js';
import { CLIENT_ID, HEADERS, makeApp, makeRepo, ORIGIN, SESSION } from './helpers.js';

const LOGIN = '/website/users/login';
const CREDENTIALS = { email: 'ana@pharmacom.com', password: 'S3nh@-Teste' };

function recordingLogin(outcome: LoginOutcome = { ok: true, message: 'login successful', session: SESSION }) {
  const calls: Array<[string, string, ClientInfo]> = [];
  const repo = makeRepo({
    login: async (email, password, client) => {
      calls.push([email, password, client]);
      return outcome;
    },
  });
  return { calls, repo };
}

test('login certo devolve o formato da Hyperflow', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: CREDENTIALS });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), {
    success: true,
    message: 'login successful',
    payload: [{ success: true, message: 'login successful', ...SESSION }],
  });
  await app.close();
});

test('repassa email, senha, Fly-Client-IP e user-agent ao banco', async () => {
  const { calls, repo } = recordingLogin();
  const app = await makeApp(repo);
  await app.inject({
    method: 'POST',
    url: LOGIN,
    headers: { ...HEADERS, 'fly-client-ip': '198.51.100.20', 'user-agent': 'Mozilla/5.0 Teste' },
    payload: CREDENTIALS,
  });
  assert.deepEqual(calls, [
    [CREDENTIALS.email, CREDENTIALS.password, { ip: '198.51.100.20', userAgent: 'Mozilla/5.0 Teste' }],
  ]);
  await app.close();
});

test('Fly-Client-IP inválido vai ao banco como null, sem erro', async () => {
  const { calls, repo } = recordingLogin();
  const app = await makeApp(repo);
  const res = await app.inject({
    method: 'POST',
    url: LOGIN,
    headers: { ...HEADERS, 'fly-client-ip': 'nao-e-ip' },
    payload: CREDENTIALS,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0][2].ip, null);
  await app.close();
});

const refusals: Array<[string, string]> = [
  ['invalid credentials', 'Login inválido.'],
  ['too many attempts, try later', 'Muitas tentativas. Tente novamente em 15 minutos.'],
  ['user is inactive', 'Usuário inativo.'],
  ['constructor', 'Login inválido.'],
];

for (const [reason, message] of refusals) {
  test(`recusa "${reason}" vira 401 "${message}"`, async () => {
    const { repo } = recordingLogin({ ok: false, reason });
    const app = await makeApp(repo);
    const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: CREDENTIALS });
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.json(), { success: false, message });
    await app.close();
  });
}

const invalidBodies: Array<[string, Record<string, unknown> | undefined]> = [
  ['sem body', undefined],
  ['sem senha', { email: CREDENTIALS.email }],
  ['senha vazia', { email: CREDENTIALS.email, password: '' }],
  ['senha com mais de 200 caracteres', { email: CREDENTIALS.email, password: 'x'.repeat(201) }],
  ['email com mais de 254 caracteres', { email: `${'a'.repeat(250)}@b.com`, password: 'x' }],
];

for (const [label, payload] of invalidBodies) {
  test(`body inválido (${label}) vira 401 sem tocar no banco`, async () => {
    const { calls, repo } = recordingLogin();
    const app = await makeApp(repo);
    const res = await app.inject({
      method: 'POST',
      url: LOGIN,
      headers: payload ? HEADERS : { client_id: CLIENT_ID },
      payload,
    });
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.json(), { success: false, message: 'Login inválido.' });
    assert.equal(calls.length, 0);
    await app.close();
  });
}

test('JSON malformado vira 400 "Requisição inválida."', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: '{"email":' });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Requisição inválida.' });
  await app.close();
});

test('sem client_id ou com client_id errado responde 403 sem tocar no banco', async () => {
  const { calls, repo } = recordingLogin();
  const app = await makeApp(repo);
  for (const headers of [{ 'content-type': 'application/json' }, { ...HEADERS, client_id: 'outro' }]) {
    const res = await app.inject({ method: 'POST', url: LOGIN, headers, payload: CREDENTIALS });
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.json(), { success: false, message: 'client_id inválido.' });
  }
  assert.equal(calls.length, 0);
  await app.close();
});

test('banco fora do ar vira 500 genérico sem vazar o erro', async () => {
  const app = await makeApp(makeRepo({ login: async () => { throw new Error('password authentication failed for user postgres'); } }));
  const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: CREDENTIALS });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { success: false, message: 'Erro interno. Tente novamente.' });
  await app.close();
});

test('limita 10 tentativas por minuto por IP', async () => {
  const app = await makeApp();
  const attempt = (ip: string) =>
    app.inject({ method: 'POST', url: LOGIN, headers: { ...HEADERS, 'fly-client-ip': ip }, payload: CREDENTIALS });

  for (let i = 0; i < 10; i += 1) {
    assert.equal((await attempt('198.51.100.1')).statusCode, 200);
  }
  const blocked = await attempt('198.51.100.1');
  assert.equal(blocked.statusCode, 429);
  assert.deepEqual(blocked.json(), { success: false, message: TOO_MANY_REQUESTS });
  assert.equal((await attempt('198.51.100.2')).statusCode, 200);
  await app.close();
});

test('X-Forwarded-For forjado não escapa do limite', async () => {
  const app = await makeApp();
  const attempt = (i: number) =>
    app.inject({
      method: 'POST',
      url: LOGIN,
      headers: { ...HEADERS, 'x-forwarded-for': `10.0.0.${i}` },
      payload: CREDENTIALS,
    });

  for (let i = 0; i < 10; i += 1) {
    assert.equal((await attempt(i)).statusCode, 200);
  }
  assert.equal((await attempt(99)).statusCode, 429);
  await app.close();
});

test('preflight CORS do navegador passa sem client_id', async () => {
  const app = await makeApp();
  const res = await app.inject({
    method: 'OPTIONS',
    url: LOGIN,
    headers: {
      origin: ORIGIN,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,client_id',
    },
  });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  assert.match(String(res.headers['access-control-allow-headers']), /client_id/);
  await app.close();
});

test('POST da origem permitida recebe header CORS', async () => {
  const app = await makeApp();
  const res = await app.inject({
    method: 'POST',
    url: LOGIN,
    headers: { ...HEADERS, origin: ORIGIN },
    payload: CREDENTIALS,
  });
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  await app.close();
});
