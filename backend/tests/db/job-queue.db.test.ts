import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgJobQueue } from '../../src/jobs/job-queue.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());
beforeEach(async () => {
  if (url) await pool.query('truncate hub.jobs restart identity');
});

test('enfileira, pega e conclui', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  const id = await queue.enqueue('payment.process', { order_nsu: 'sale-order-1-pix' });
  assert.ok(id);

  const job = await queue.claim();
  assert.equal(job?.kind, 'payment.process');
  assert.deepEqual(job?.payload, { order_nsu: 'sale-order-1-pix' });
  assert.equal(job?.attempts, 1);
  assert.equal(await queue.claim(), null, 'tarefa travada não é entregue de novo');

  await queue.complete(job!.id, { ok: true });
  const { rows } = await pool.query('select status, result from hub.jobs where id = $1', [job!.id]);
  assert.deepEqual(rows[0], { status: 'done', result: { ok: true } });
});

test('mesma dedupe_key não cria segunda tarefa', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  assert.ok(await queue.enqueue('a', {}, { dedupeKey: 'webhook:x' }));
  assert.equal(await queue.enqueue('a', {}, { dedupeKey: 'webhook:x' }), null);
  const { rows } = await pool.query('select count(*)::int as n from hub.jobs');
  assert.equal(rows[0].n, 1);
});

test('tarefa agendada para o futuro ainda não é entregue', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  await queue.enqueue('a', {}, { runAt: new Date(Date.now() + 60_000) });
  assert.equal(await queue.claim(), null);
});

test('falha volta para a fila até esgotar as tentativas', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  await queue.enqueue('a', {}, { maxAttempts: 2 });

  const first = await queue.claim();
  assert.equal(await queue.fail(first!.id, 'erro 1', 0), 'retry');
  const second = await queue.claim();
  assert.equal(second?.attempts, 2);
  assert.equal(await queue.fail(second!.id, 'erro 2', 0), 'failed');
  assert.equal(await queue.claim(), null);

  const { rows } = await pool.query('select status, last_error from hub.jobs');
  assert.deepEqual(rows[0], { status: 'failed', last_error: 'erro 2' });
});

test('falha permanente não volta para a fila', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  await queue.enqueue('a', {});
  const job = await queue.claim();
  await queue.failPermanently(job!.id, 'pedido inexistente');
  assert.equal(await queue.claim(), null);
});

test('tarefa abandonada no meio volta para a fila', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  await queue.enqueue('a', {});
  const job = await queue.claim();
  await pool.query("update hub.jobs set locked_at = now() - interval '1 hour' where id = $1", [job!.id]);

  assert.equal(await queue.releaseStale(10 * 60_000), 1);
  assert.equal((await queue.claim())?.id, job!.id);
});

test('dois consumidores simultâneos nunca pegam a mesma tarefa', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  for (let i = 0; i < 20; i++) await queue.enqueue('a', { i });
  const claimed = await Promise.all(Array.from({ length: 30 }, () => queue.claim()));
  const ids = claimed.filter(Boolean).map((job) => job!.id);
  assert.equal(ids.length, 20);
  assert.equal(new Set(ids).size, 20);
});

test('retry reabre só a tarefa que falhou de vez, com tentativas zeradas', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  await queue.enqueue('shipping.create_label', { sale_order_id: '1' }, { dedupeKey: 'label:1', maxAttempts: 1 });
  const job = await queue.claim();
  assert.equal(await queue.fail(job!.id, 'Saldo insuficiente', 0), 'failed');

  assert.deepEqual(await queue.retry('label:1'), { status: 'requeued', lastError: 'Saldo insuficiente' });
  const { rows: [row] } = await pool.query("select status, attempts from hub.jobs where dedupe_key = 'label:1'");
  assert.deepEqual(row, { status: 'pending', attempts: 0 });
  assert.equal((await queue.claim())?.id, job!.id);
});

test('retry não mexe em tarefa pendente, rodando ou concluída', { skip }, async () => {
  const queue = createPgJobQueue(pool);
  assert.deepEqual(await queue.retry('label:9'), { status: 'missing', lastError: null });
  await queue.enqueue('a', {}, { dedupeKey: 'label:9' });
  assert.equal((await queue.retry('label:9')).status, 'pending');
  const job = await queue.claim();
  assert.equal((await queue.retry('label:9')).status, 'running');
  await queue.complete(job!.id);
  assert.equal((await queue.retry('label:9')).status, 'done');
});
