import assert from 'node:assert/strict';
import test from 'node:test';
import { makeApp, makeRepo, ORIGIN } from './helpers.js';

test('GET /health responde ok quando o banco responde', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true });
  await app.close();
});

test('GET /health responde 503 quando o banco falha', async () => {
  const app = await makeApp(makeRepo({ ping: async () => { throw new Error('db down'); } }));
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.json(), { ok: false });
  await app.close();
});

test('CORS libera a origem permitida', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: ORIGIN } });
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  await app.close();
});

test('CORS não libera outra origem', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example' } });
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  await app.close();
});
