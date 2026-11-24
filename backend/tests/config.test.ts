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
    jobsEnabled: false,
    publicApiUrl: null,
    infinitePayHandle: null,
    hyperflow: null,
    hyperflowInboundSecret: null,
    campaignDispatchEnabled: false,
    fiadoReminderPhones: [],
    notifyTrackingAvailable: false,
    metaCatalogId: '955507900848313',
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
    refreshToken: null,
    oauth: null,
  });
});

test('Melhor Envio com token exige e-mail', () => {
  assert.throws(() => loadConfig({ ...base, MELHOR_ENVIO_TOKEN: 'tok' }), /MELHOR_ENVIO_EMAIL/);
});

test('renovação do token do Melhor Envio exige client id e secret', () => {
  const me = loadConfig({
    ...base,
    MELHOR_ENVIO_TOKEN: 'tok',
    MELHOR_ENVIO_EMAIL: 'ops@x.com',
    MELHOR_ENVIO_REFRESH_TOKEN: 'ref',
    MELHOR_ENVIO_CLIENT_ID: '1',
    MELHOR_ENVIO_CLIENT_SECRET: 's',
  }).melhorEnvio;
  assert.equal(me?.refreshToken, 'ref');
  assert.deepEqual(me?.oauth, { clientId: '1', clientSecret: 's' });
});

test('fila de tarefas só liga com JOBS_ENABLED=true', () => {
  assert.equal(loadConfig({ ...base, JOBS_ENABLED: 'true' }).jobsEnabled, true);
  assert.equal(loadConfig({ ...base, JOBS_ENABLED: '1' }).jobsEnabled, false);
});

test('integrações de pagamento e mensagens', () => {
  const config = loadConfig({
    ...base,
    PUBLIC_API_URL: 'https://pharmacom-hub-api.fly.dev/',
    INFINITEPAY_HANDLE: 'pharmacom',
    HYPERFLOW_BROADCAST_URL: 'https://runtime.hyperflowapis.global/api/x/broadcasts/',
    HYPERFLOW_CLIENT_ID: 'cid',
  });
  assert.equal(config.publicApiUrl, 'https://pharmacom-hub-api.fly.dev');
  assert.equal(config.infinitePayHandle, 'pharmacom');
  assert.deepEqual(config.hyperflow, {
    broadcastUrl: 'https://runtime.hyperflowapis.global/api/x/broadcasts',
    clientId: 'cid',
    clientSecret: null,
  });
});

test('PUBLIC_API_URL precisa ser https (exceto localhost)', () => {
  assert.throws(() => loadConfig({ ...base, PUBLIC_API_URL: 'http://exemplo.com' }), /https/);
  assert.equal(loadConfig({ ...base, PUBLIC_API_URL: 'http://localhost:8080' }).publicApiUrl, 'http://localhost:8080');
});
