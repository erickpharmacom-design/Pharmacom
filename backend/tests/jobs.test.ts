import assert from 'node:assert/strict';
import test from 'node:test';
import { createBroadcastHandler, enqueueBroadcast } from '../src/broadcasts/broadcasts.js';
import type { Job, JobQueue } from '../src/jobs/job-queue.js';
import type { JobContext } from '../src/jobs/worker.js';
import { backoffMs, createWorker, PermanentJobError } from '../src/jobs/worker.js';

const ctx = {} as JobContext;
const silent = { info() {}, warn() {}, error() {} };

// ── Mensagens (rota /broadcasts/<reason> da Hyperflow) ────────────────────────

function fakeFetch(status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{}', { status });
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}

const config = (fetchFn: typeof fetch) => ({
  baseUrl: 'https://hyperflow.test/api/x/broadcasts/',
  clientId: 'cid',
  clientSecret: 'secret',
  fetch: fetchFn,
});

test('envia para /broadcasts/<reason> com o corpo e as credenciais', async () => {
  const { calls, fetchFn } = fakeFetch();
  const body = { phone: '5511988887777', name: 'João', sale_order_id: '259' };
  await createBroadcastHandler(config(fetchFn))({ reason: 'pagamento_aprovado_sem_rastreio', body }, ctx);

  assert.equal(calls[0].url, 'https://hyperflow.test/api/x/broadcasts/pagamento_aprovado_sem_rastreio');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), body);
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.client_id, 'cid');
  assert.equal(headers.client_secret, 'secret');
});

test('enviar_carrinho preserva o contrato legado com user_phone', async () => {
  const { calls, fetchFn } = fakeFetch();
  const body = {
    phone: '+55 (38) 99188-6083',
    catalog_id: '955507900848313',
    include_insurance: false,
    include_discount: false,
    products: [{ id: '197', quantity: 1 }],
    user_id: '16a74c0c-1802-4590-915b-ce33235aff47',
  };
  await createBroadcastHandler(config(fetchFn))({ reason: 'enviar_carrinho', body }, ctx);

  assert.equal(calls[0].url, 'https://hyperflow.test/api/x/broadcasts/enviar_carrinho');
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    user_phone: '5538991886083',
    catalog_id: '955507900848313',
    include_insurance: false,
    include_discount: false,
    products: [{ id: '197', quantity: 1 }],
    user_id: '16a74c0c-1802-4590-915b-ce33235aff47',
  });
});

test('resposta fora de 2xx falha para tentar de novo', async () => {
  const { fetchFn } = fakeFetch(502);
  await assert.rejects(
    createBroadcastHandler(config(fetchFn))({ reason: 'aviso_reposicao', body: { phone: '5511988887777' } }, ctx),
    (error) => !(error instanceof PermanentJobError),
  );
});

test('motivo desconhecido ou telefone inválido não tentam de novo', async () => {
  const { fetchFn, calls } = fakeFetch();
  const handler = createBroadcastHandler(config(fetchFn));
  await assert.rejects(handler({ reason: 'outro', body: { phone: '5511988887777' } }, ctx), PermanentJobError);
  await assert.rejects(handler({ reason: 'aviso_reposicao', body: { phone: '123' } }, ctx), PermanentJobError);
  assert.equal(calls.length, 0);
});

test('agenda a mensagem com o telefone só em dígitos e chave por pedido', async () => {
  const enqueued: unknown[] = [];
  const enqueue = (async (...args: unknown[]) => (enqueued.push(args), '1')) as JobQueue['enqueue'];
  await enqueueBroadcast(enqueue, 'rastreio_disponivel', { phone: '+55 (11) 98888-7777', sale_order_id: '9' }, '9');
  assert.deepEqual(enqueued[0], [
    'broadcast.send',
    { reason: 'rastreio_disponivel', body: { phone: '5511988887777', sale_order_id: '9' } },
    { dedupeKey: 'broadcast:rastreio_disponivel:9', maxAttempts: 10 },
  ]);
});

// ── Worker ─────────────────────────────────────────────────────────────────────

function fakeQueue(jobs: Job[]) {
  const events: unknown[] = [];
  const queue: JobQueue = {
    enqueue: async () => '1',
    claim: async () => jobs.shift() ?? null,
    complete: async (id, result) => void events.push(['complete', id, result]),
    fail: async (id, error, retryInMs) => (events.push(['fail', id, error, retryInMs]), 'retry'),
    failPermanently: async (id, error) => void events.push(['failPermanently', id, error]),
    releaseStale: async () => 0,
  };
  return { queue, events };
}

const job = (kind: string, attempts = 1): Job => ({ id: '7', kind, payload: { a: 1 }, attempts, maxAttempts: 8 });

test('espera entre tentativas cresce até 1 hora', () => {
  assert.equal(backoffMs(1), 30_000);
  assert.equal(backoffMs(2), 60_000);
  assert.equal(backoffMs(20), 60 * 60_000);
});

test('tarefa bem-sucedida é concluída com o resultado', async () => {
  const { queue, events } = fakeQueue([job('ok')]);
  const worker = createWorker({ queue, log: silent, handlers: { ok: async (payload) => ({ got: payload }) } });
  assert.equal(await worker.runOnce(), true);
  assert.deepEqual(events, [['complete', '7', { got: { a: 1 } }]]);
  assert.equal(await worker.runOnce(), false, 'fila vazia');
});

test('erro comum agenda nova tentativa com espera', async () => {
  const { queue, events } = fakeQueue([job('boom', 2)]);
  const worker = createWorker({ queue, log: silent, handlers: { boom: async () => Promise.reject(new Error('x')) } });
  await worker.runOnce();
  assert.deepEqual(events, [['fail', '7', 'x', 60_000]]);
});

test('erro permanente não tenta de novo', async () => {
  const { queue, events } = fakeQueue([job('bad')]);
  const worker = createWorker({ queue, log: silent, handlers: { bad: async () => Promise.reject(new PermanentJobError('inválido')) } });
  await worker.runOnce();
  assert.deepEqual(events, [['failPermanently', '7', 'inválido']]);
});

test('tipo sem handler fica registrado como falha', async () => {
  const { queue, events } = fakeQueue([job('desconhecido')]);
  await createWorker({ queue, log: silent, handlers: {} }).runOnce();
  assert.match(String((events[0] as unknown[])[2]), /desconhecido/);
});
