import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClientInfo } from '../src/auth/auth.repository.js';
import { CLIENT_ID, HEADERS, makeApp, makeRepo, SESSION } from './helpers.js';

const REFRESH = '/website/users/refresh-token';
const LOGOUT = '/website/users/logout';

test('refresh certo devolve a sessão nova no formato da Hyperflow', async () => {
  const calls: Array<[string, ClientInfo]> = [];
  const app = await makeApp(makeRepo({ refresh: async (token, client) => { calls.push([token, client]); return SESSION; } }));
  const res = await app.inject({
    method: 'POST',
    url: REFRESH,
    headers: { ...HEADERS, 'fly-client-ip': '198.51.100.30', 'user-agent': 'UA' },
    payload: { refresh_token: 'refresh-old' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'token refreshed', payload: [SESSION] });
  assert.deepEqual(calls, [['refresh-old', { ip: '198.51.100.30', userAgent: 'UA' }]]);
  await app.close();
});

test('refresh com token recusado vira 401 "Login inválido."', async () => {
  const app = await makeApp(makeRepo({ refresh: async () => null }));
  const res = await app.inject({ method: 'POST', url: REFRESH, headers: HEADERS, payload: { refresh_token: 'x' } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Login inválido.' });
  await app.close();
});

test('refresh sem token vira 401 sem tocar no banco', async () => {
  let called = false;
  const app = await makeApp(makeRepo({ refresh: async () => { called = true; return SESSION; } }));
  const res = await app.inject({ method: 'POST', url: REFRESH, headers: HEADERS, payload: {} });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Login inválido.' });
  assert.equal(called, false);
  await app.close();
});

test('refresh também tem limite de 10 por minuto por IP', async () => {
  const app = await makeApp();
  const attempt = () => app.inject({ method: 'POST', url: REFRESH, headers: HEADERS, payload: { refresh_token: 'x' } });
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await attempt()).statusCode, 200);
  }
  assert.equal((await attempt()).statusCode, 429);
  await app.close();
});

function recordingLogout(result = true) {
  const tokens: string[] = [];
  const repo = makeRepo({ logout: async (token) => { tokens.push(token); return result; } });
  return { tokens, repo };
}

test('logout usa o token do header Authorization', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({
    method: 'POST',
    url: LOGOUT,
    headers: { ...HEADERS, authorization: 'Bearer tok-header' },
    payload: { access_token: 'tok-body' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Logout realizado com sucesso.' });
  assert.deepEqual(tokens, ['tok-header']);
  await app.close();
});

test('logout usa access_token do body quando não há header', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: HEADERS, payload: { access_token: 'tok-body' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(tokens, ['tok-body']);
  await app.close();
});

test('logout de sessão inexistente vira 401 "Requisição recusada."', async () => {
  const { repo } = recordingLogout(false);
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: { client_id: CLIENT_ID, authorization: 'Bearer x' } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Requisição recusada.' });
  await app.close();
});

test('logout sem token vira 401 sem tocar no banco', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: { client_id: CLIENT_ID } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Requisição recusada.' });
  assert.deepEqual(tokens, []);
  await app.close();
});

test('logout exige client_id', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: { authorization: 'Bearer x' } });
  assert.equal(res.statusCode, 403);
  assert.deepEqual(tokens, []);
  await app.close();
});
