import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';

const base = {
  DB_URL: 'postgresql://user:pass@host:5432/db',
  CLIENT_ID: 'abc',
  ALLOWED_ORIGINS: 'http://localhost:5173, https://app.example.com/',
};

test('lê e normaliza as variáveis', () => {
  assert.deepEqual(loadConfig(base), {
    port: 8080,
    databaseUrl: base.DB_URL,
    clientId: 'abc',
    allowedOrigins: ['http://localhost:5173', 'https://app.example.com'],
    trustFlyClientIp: false,
    melhorEnvio: null,
  });
});

test('só confia no Fly-Client-IP rodando no Fly', () => {
  assert.equal(loadConfig({ ...base, FLY_APP_NAME: 'pharmacom-hub-api' }).trustFlyClientIp, true);
  assert.equal(loadConfig({ ...base, FLY_APP_NAME: ' ' }).trustFlyClientIp, false);
});

test('usa PORT quando definida', () => {
  assert.equal(loadConfig({ ...base, PORT: '3000' }).port, 3000);
});

test('lista todas as variáveis ausentes sem vazar valores', () => {
  assert.throws(
    () => loadConfig({ DB_URL: 'postgresql://user:segredo@host/db' }),
    (error: Error) => {
      assert.match(error.message, /CLIENT_ID, ALLOWED_ORIGINS/);
      assert.doesNotMatch(error.message, /segredo/);
      return true;
    },
  );
});

test('trata variável só com espaços como ausente', () => {
  assert.throws(() => loadConfig({ ...base, CLIENT_ID: '   ' }), /CLIENT_ID/);
});

test('rejeita PORT inválida', () => {
  assert.throws(() => loadConfig({ ...base, PORT: 'abc' }), /PORT inválida/);
});

test('Melhor Envio fica desligado sem token', () => {
  assert.equal(loadConfig(base).melhorEnvio, null);
});

test('Melhor Envio ligado com token e e-mail', () => {
  assert.deepEqual(loadConfig({ ...base, MELHOR_ENVIO_TOKEN: ' tok ', MELHOR_ENVIO_EMAIL: 'ops@x.com' }).melhorEnvio, {
    token: 'tok',
    email: 'ops@x.com',
    baseUrl: 'https://www.melhorenvio.com.br',
  });
});

test('Melhor Envio com token exige e-mail', () => {
  assert.throws(() => loadConfig({ ...base, MELHOR_ENVIO_TOKEN: 'tok' }), /MELHOR_ENVIO_EMAIL/);
});
