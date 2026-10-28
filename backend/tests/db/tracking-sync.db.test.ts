import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import type { Rpc } from '../../src/db/rpc.js';
import type { JobContext } from '../../src/jobs/worker.js';
import { createTrackingSyncHandler } from '../../src/shipping/tracking-sync.job.js';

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
  if (!url) return;
  await pool.query('truncate hub.shipments');
  await pool.query(`
    insert into hub.shipments (sale_order_id, stage, melhor_envio_order_id, selected_quote, tracking_code) values
      (1, 'saved', 'me-1', '{"name":"SEDEX","company":{"name":"Correios"}}', null),
      (2, 'saved', 'me-2', null, 'JA-TINHA'),
      (3, 'saved', 'me-3', null, null)`);
});

function setup(notifyTrackingAvailable: boolean) {
  const rpcCalls: unknown[] = [];
  const rpc = (async (fn: string, args: unknown) => {
    rpcCalls.push([fn, args]);
    if (fn === 'orders.get_melhor_envio_tracking_sync_candidates') {
      return [{ melhor_envio_order_id: 'me-1' }, { melhor_envio_order_id: 'me-1' }, { melhor_envio_order_id: 'me-2' }, { melhor_envio_order_id: 'me-3' }, {}];
    }
    return { updated: 3 };
  }) as Rpc;
  const trackingMap = { 'me-1': { tracking: 'AD9BR' }, 'me-2': { tracking: 'OUTRO' }, 'me-3': { tracking: null } };
  const enqueued: unknown[] = [];
  const handler = createTrackingSyncHandler({
    rpc,
    db: pool,
    melhorEnvio: { tracking: async (ids) => (assert.deepEqual(ids, ['me-1', 'me-2', 'me-3']), trackingMap) },
    shippingRepo: { context: async () => ({ client: { phone: '+55 11 98888-7777', full_name: 'Ana Souza' } }) },
    notifyTrackingAvailable,
  });
  const ctx = { enqueue: async (...args: unknown[]) => (enqueued.push(args), '1') } as unknown as JobContext;
  return { handler, ctx, rpcCalls, enqueued, trackingMap };
}

test('aplica o rastreio no banco e avisa quem estava sem rastreio', { skip }, async () => {
  const { handler, ctx, rpcCalls, enqueued, trackingMap } = setup(true);
  const result = (await handler({}, ctx)) as Record<string, unknown>;

  assert.deepEqual(rpcCalls[1], ['orders.apply_melhor_envio_tracking_sync', { p_payload: { value: trackingMap, cast: 'jsonb' } }]);
  assert.equal(result.checked, 3);
  assert.equal(result.notified, 1);
  assert.deepEqual(enqueued[0], [
    'broadcast.send',
    {
      reason: 'rastreio_disponivel',
      body: { phone: '5511988887777', name: 'Ana', sale_order_id: '1', tracking_code: 'AD9BR', carrier: 'Correios - Sedex' },
    },
    { dedupeKey: 'broadcast:rastreio_disponivel:1', maxAttempts: 10 },
  ]);
  const { rows } = await pool.query('select sale_order_id::int, tracking_code from hub.shipments order by 1');
  assert.deepEqual(rows, [
    { sale_order_id: 1, tracking_code: 'AD9BR' },
    { sale_order_id: 2, tracking_code: 'JA-TINHA' },
    { sale_order_id: 3, tracking_code: null },
  ]);
});

test('com o aviso desligado, só grava o rastreio', { skip }, async () => {
  const { handler, ctx, enqueued } = setup(false);
  await handler({}, ctx);
  assert.equal(enqueued.length, 0);
  const { rows } = await pool.query('select tracking_code from hub.shipments where sale_order_id = 1');
  assert.equal(rows[0].tracking_code, 'AD9BR');
});

test('sem candidatos não chama o Melhor Envio', { skip }, async () => {
  const handler = createTrackingSyncHandler({
    rpc: (async () => []) as Rpc,
    db: pool,
    melhorEnvio: { tracking: async () => assert.fail('não deveria chamar') },
    shippingRepo: { context: async () => null },
    notifyTrackingAvailable: true,
  });
  assert.deepEqual(await handler({}, {} as JobContext), { checked: 0, message: 'Nenhum envio ativo para sincronizar.' });
});
