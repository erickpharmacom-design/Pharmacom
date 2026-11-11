import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rpc } from '../src/db/rpc.js';
import type { JobContext } from '../src/jobs/worker.js';
import { createTrackingSyncHandler } from '../src/shipping/tracking-sync.job.js';

const ctx = { enqueue: async () => '1' } as unknown as JobContext;
const db = { query: async () => ({ rows: [] }) } as never;

/** Fila como a do banco: sai primeiro quem foi conferido há mais tempo; conferir manda para o fim. */
function rotatingQueue(total: number, { unknown = new Set<string>() } = {}) {
  const queue = Array.from({ length: total }, (_, i) => `me-${i + 1}`);
  const trackingCalls: string[][] = [];
  const rpc = (async (fn: string, args: { p_limit?: number; p_payload?: { value: Record<string, unknown> } }) => {
    if (fn === 'orders.get_melhor_envio_tracking_sync_candidates') {
      return queue.slice(0, args.p_limit).map((id) => ({ melhor_envio_order_id: id }));
    }
    // Só os que o Melhor Envio devolveu são atualizados (e vão para o fim da fila).
    for (const id of Object.keys(args.p_payload!.value)) queue.push(...queue.splice(queue.indexOf(id), 1));
    return { checked: Object.keys(args.p_payload!.value).length };
  }) as Rpc;
  const melhorEnvio = {
    tracking: async (ids: string[]) => {
      trackingCalls.push(ids);
      return Object.fromEntries(ids.filter((id) => !unknown.has(id)).map((id) => [id, { status: 'posted' }]));
    },
  };
  const handler = createTrackingSyncHandler({
    rpc,
    db,
    melhorEnvio,
    shippingRepo: { context: async () => null },
    notifyTrackingAvailable: false,
  });
  return { handler, trackingCalls };
}

test('confere todos os envios ativos, mesmo com mais de 100 na fila', async () => {
  const { handler, trackingCalls } = rotatingQueue(250);
  const result = (await handler({}, ctx)) as { checked: number; apply_result: unknown[] };

  assert.deepEqual(trackingCalls.map((ids) => ids.length), [100, 100, 50]);
  assert.equal(new Set(trackingCalls.flat()).size, 250);
  assert.equal(result.checked, 250);
  assert.equal(result.apply_result.length, 3);
});

test('envio que o Melhor Envio não devolve não trava a fila nem é consultado duas vezes', async () => {
  const { handler, trackingCalls } = rotatingQueue(150, { unknown: new Set(['me-1', 'me-2']) });
  const result = (await handler({}, ctx)) as { checked: number };

  assert.equal(result.checked, 150);
  assert.equal(trackingCalls.flat().length, 150);
});

test('com a função antiga (sempre o mesmo lote) para no segundo lote', async () => {
  const sameBatch = Array.from({ length: 100 }, (_, i) => ({ melhor_envio_order_id: `me-${i}` }));
  let trackingCalls = 0;
  const handler = createTrackingSyncHandler({
    rpc: (async (fn: string) => (fn === 'orders.get_melhor_envio_tracking_sync_candidates' ? sameBatch : {})) as Rpc,
    db,
    melhorEnvio: { tracking: async () => (trackingCalls++, {}) },
    shippingRepo: { context: async () => null },
    notifyTrackingAvailable: false,
  });

  assert.equal(((await handler({}, ctx)) as { checked: number }).checked, 100);
  assert.equal(trackingCalls, 1);
});
