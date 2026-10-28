import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN } from './helpers.js';

// Duas sessões válidas, uma para cada usuário.
const TOKENS: Record<string, string> = { 'token-ana': 'user-ana', 'token-bia': 'user-bia' };

async function makeApp(trustFlyClientIp = false) {
  return buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID, trustFlyClientIp },
    repo: makeRepo({
      validate: async (token) => (TOKENS[token] ? { userId: TOKENS[token], expiresAt: '2099-01-01T00:00:00.000Z' } : null),
    }),
    dashboardRepo: makeDashboardRepo().repo,
  });
}

const read = (token: string, ip = '198.51.100.7') => ({
  method: 'POST' as const,
  url: '/website/contacts/get_athletes_performance',
  headers: { ...HEADERS, authorization: `Bearer ${token}`, 'fly-client-ip': ip },
  payload: {},
});

test('com sessão, o limite é por usuário: dois usuários no mesmo IP não dividem a cota', async () => {
  const app = await makeApp(true);
  // A 1ª requisição de cada token põe a sessão no cache e conta pelo IP; as seguintes, pelo usuário.
  await app.inject(read('token-ana'));
  for (let i = 0; i < 120; i += 1) assert.equal((await app.inject(read('token-ana'))).statusCode, 200);
  assert.equal((await app.inject(read('token-ana'))).statusCode, 429);
  assert.equal((await app.inject(read('token-bia'))).statusCode, 200);
  assert.equal((await app.inject(read('token-bia'))).statusCode, 200);
  await app.close();
});

test('o mesmo usuário em IPs diferentes divide a cota', async () => {
  const app = await makeApp(true);
  await app.inject(read('token-ana', '198.51.100.1'));
  for (let i = 0; i < 120; i += 1) await app.inject(read('token-ana', `198.51.100.${(i % 200) + 2}`));
  assert.equal((await app.inject(read('token-ana', '203.0.113.9'))).statusCode, 429);
  await app.close();
});

test('fora do Fly, Fly-Client-IP forjado não escapa do limite de login', async () => {
  const app = await makeApp(false);
  const attempt = (ip: string) =>
    app.inject({
      method: 'POST',
      url: '/website/users/login',
      headers: { ...HEADERS, 'fly-client-ip': ip },
      payload: { email: 'a@b.c', password: 'x' },
    });
  for (let i = 0; i < 10; i += 1) assert.notEqual((await attempt(`198.51.100.${i + 1}`)).statusCode, 429);
  assert.equal((await attempt('198.51.100.99')).statusCode, 429);
  await app.close();
});

test('logout tem limite (cada chamada vai ao banco)', async () => {
  const app = await makeApp(false);
  const logout = () =>
    app.inject({ method: 'POST', url: '/website/users/logout', headers: { ...HEADERS, authorization: 'Bearer token-inexistente' } });
  for (let i = 0; i < 10; i += 1) assert.notEqual((await logout()).statusCode, 429);
  assert.equal((await logout()).statusCode, 429);
  await app.close();
});

test('token inválido também é contado: não dá para martelar o banco com tokens inventados', async () => {
  let dbCalls = 0;
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo({ validate: async () => { dbCalls += 1; return null; } }),
    dashboardRepo: makeDashboardRepo().repo,
  });
  const codes: number[] = [];
  for (let i = 0; i < 125; i += 1) codes.push((await app.inject(read(`inventado-${i}`))).statusCode);
  assert.equal(codes.filter((code) => code === 401).length, 120);
  assert.equal(codes.filter((code) => code === 429).length, 5);
  assert.equal(dbCalls, 120);
  await app.close();
});
