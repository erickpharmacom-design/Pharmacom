import assert from 'node:assert/strict';
import test from 'node:test';
import type { RetryOutcome } from '../src/jobs/job-queue.js';
import { createLabelRetry } from '../src/shipping/retry-label.js';

function setup({ paid = true, outcome = { status: 'missing', lastError: null } as RetryOutcome, enqueued = '1' as string | null } = {}) {
  const calls: unknown[][] = [];
  const queue = {
    retry: async (key: string) => (calls.push(['retry', key]), outcome),
    enqueue: async (...args: unknown[]) => (calls.push(['enqueue', ...args]), enqueued),
  };
  const retry = createLabelRetry({ isPaid: async () => paid, queue: queue as never });
  return { retry, calls };
}

test('pedido não pago não mexe na fila', async () => {
  const { retry, calls } = setup({ paid: false });
  assert.deepEqual(await retry('259'), { status: 'not_paid' });
  assert.equal(calls.length, 0);
});

test('tarefa que falhou volta para a fila com o motivo da falha', async () => {
  const { retry, calls } = setup({ outcome: { status: 'requeued', lastError: 'Saldo insuficiente' } });
  assert.deepEqual(await retry('259'), { status: 'requeued', lastError: 'Saldo insuficiente' });
  assert.deepEqual(calls, [['retry', 'label:259']]);
});

test('pedido sem tarefa (pago pela Hyperflow) ganha uma nova', async () => {
  const { retry, calls } = setup();
  assert.deepEqual(await retry('259'), { status: 'queued' });
  assert.deepEqual(calls[1], [
    'enqueue',
    'shipping.create_label',
    { sale_order_id: '259', source: 'manual_retry' },
    { dedupeKey: 'label:259', maxAttempts: 12 },
  ]);
});

test('tarefa em andamento ou concluída não é duplicada', async () => {
  assert.deepEqual(await setup({ outcome: { status: 'running', lastError: null } }).retry('1'), { status: 'in_progress' });
  assert.deepEqual(await setup({ outcome: { status: 'pending', lastError: null } }).retry('1'), { status: 'in_progress' });
  assert.deepEqual(await setup({ outcome: { status: 'done', lastError: null } }).retry('1'), { status: 'already_done' });
  assert.deepEqual(await setup({ enqueued: null }).retry('1'), { status: 'in_progress' });
});
