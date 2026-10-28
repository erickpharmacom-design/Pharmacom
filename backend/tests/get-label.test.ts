import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { type MelhorEnvioClient, MelhorEnvioError } from '../src/melhor-envio/melhor-envio.client.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN } from './helpers.js';

const FRENTE = 'https://me-0047-prod.s3.amazonaws.com/pdf/frente.pdf';
const VERSO = 'https://me-0047-prod.s3.amazonaws.com/dace/verso.pdf';

function makeMelhorEnvio(overrides: Partial<MelhorEnvioClient> = {}) {
  const calls: string[] = [];
  const client: MelhorEnvioClient = {
    labelUrl: async (id) => { calls.push(`pdf:${id}`); return FRENTE; },
    daceUrl: async (id) => { calls.push(`dace:${id}`); return VERSO; },
    balance: async () => { calls.push('balance'); return { balance: 152.4, reserved: 30, debts: null }; },
    ...overrides,
  };
  return { client, calls };
}

async function appWith({
  meOrderId = 'me-uuid' as string | null,
  melhorEnvio = makeMelhorEnvio().client as MelhorEnvioClient | null,
} = {}) {
  const dashboard = makeDashboardRepo({ melhorEnvioOrderId: async () => meOrderId });
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: dashboard.repo,
    melhorEnvio,
  });
  return { app, dashboard };
}

const LABEL = { method: 'POST' as const, url: '/website/orders/get_label', headers: AUTH_HEADERS, payload: { sale_order_id: 42 } };

test('devolve frente (etiqueta) e verso (DACE) como a Hyperflow', async () => {
  const me = makeMelhorEnvio();
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { frente: FRENTE, verso: VERSO });
  assert.deepEqual(me.calls.sort(), ['dace:me-uuid', 'pdf:me-uuid']);
  await app.close();
});

test('sem DACE devolve só a frente', async () => {
  const me = makeMelhorEnvio({ daceUrl: async () => null });
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { frente: FRENTE });
  await app.close();
});

test('pedido sem envio no Melhor Envio responde 404', async () => {
  const { app } = await appWith({ meOrderId: null });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.json(), { success: false, message: 'Este pedido ainda não tem etiqueta no Melhor Envio.' });
  await app.close();
});

test('etiqueta indisponível no Melhor Envio responde 409', async () => {
  const me = makeMelhorEnvio({ labelUrl: async () => null });
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.json(), {
    success: false,
    message: 'Etiqueta indisponível no Melhor Envio no momento. Tente novamente em instantes.',
  });
  await app.close();
});

test('falha do Melhor Envio responde 502 sem vazar detalhes', async () => {
  const me = makeMelhorEnvio({ labelUrl: async () => { throw new Error('Melhor Envio respondeu 401 em /imprimir/pdf'); } });
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.json(), { success: false, message: 'Não foi possível buscar a etiqueta no Melhor Envio.' });
  await app.close();
});

test('falha só na DACE ainda devolve a frente', async () => {
  const me = makeMelhorEnvio({ daceUrl: async () => { throw new Error('timeout'); } });
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { frente: FRENTE });
  await app.close();
});

test('sem token do Melhor Envio configurado responde 503', async () => {
  const { app, dashboard } = await appWith({ melhorEnvio: null });
  const res = await app.inject(LABEL);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.json(), { success: false, message: 'Integração com o Melhor Envio não configurada.' });
  assert.deepEqual(dashboard.calls, []);
  await app.close();
});

test('exige login e sale_order_id válido', async () => {
  const { app } = await appWith();
  assert.equal((await app.inject({ ...LABEL, headers: HEADERS })).statusCode, 401);
  assert.equal((await app.inject({ ...LABEL, payload: { sale_order_id: 'abc' } })).statusCode, 400);
  assert.equal((await app.inject({ ...LABEL, payload: {} })).statusCode, 400);
  await app.close();
});

test('etiqueta tem limite de 60 por minuto (cada uma chama o Melhor Envio 2 vezes)', async () => {
  const { app } = await appWith();
  // A 1ª requisição põe a sessão no cache e conta pelo IP; as seguintes contam pelo usuário.
  await app.inject(LABEL);
  for (let i = 0; i < 60; i += 1) {
    assert.equal((await app.inject(LABEL)).statusCode, 200);
  }
  assert.equal((await app.inject(LABEL)).statusCode, 429);
  await app.close();
});

const BALANCE = { method: 'POST' as const, url: '/website/melhor_envio/get_balance', headers: AUTH_HEADERS, payload: {} };

test('saldo do Melhor Envio para o card do Início, com cache', async () => {
  const me = makeMelhorEnvio();
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(BALANCE);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, balance: 152.4, reserved: 30, debts: null });
  await app.inject(BALANCE);
  assert.deepEqual(me.calls, ['balance']);
  await app.close();
});

test('saldo: token sem permissão vira mensagem clara', async () => {
  const me = makeMelhorEnvio({ balance: async () => { throw new MelhorEnvioError('403', 403, null); } });
  const { app } = await appWith({ melhorEnvio: me.client });
  const res = await app.inject(BALANCE);
  assert.equal(res.statusCode, 502);
  assert.match(res.json().message, /permissão/);
  await app.close();
});

test('saldo sem Melhor Envio configurado responde 503', async () => {
  const { app } = await appWith({ melhorEnvio: null });
  const res = await app.inject(BALANCE);
  assert.equal(res.statusCode, 503);
  await app.close();
});

test('saldo exige sessão', async () => {
  const { app } = await appWith();
  const res = await app.inject({ ...BALANCE, headers: HEADERS });
  assert.equal(res.statusCode, 401);
  await app.close();
});
