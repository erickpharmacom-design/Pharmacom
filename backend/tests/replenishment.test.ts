import assert from 'node:assert/strict';
import test from 'node:test';
import type { Rpc } from '../src/db/rpc.js';
import type { JobContext } from '../src/jobs/worker.js';
import { createReplenishmentHandler } from '../src/reminders/replenishment.job.js';

test('cada cliente recebe o aviso do próprio produto, uma vez por dia', async () => {
  const rows = [
    { telefone_cliente: '(11) 98888-7777', nome_produto: 'Produto A', nome_completo: 'Ana Souza' },
    { telefone_cliente: '5521977776666', nome_produto: 'Produto B', nome_completo: 'Bruno Lima' },
    { telefone_cliente: '123', nome_produto: 'Produto C' },
    { telefone_cliente: '5521977776666', nome_produto: '' },
  ];
  const rpc = (async (fn: string) => (assert.equal(fn, 'orders.api_list_replenishment_reminders'), rows)) as Rpc;
  const enqueued: unknown[] = [];
  const ctx = { enqueue: async (...args: unknown[]) => (enqueued.push(args), '1') } as unknown as JobContext;

  const result = await createReplenishmentHandler({ rpc, today: () => new Date('2026-10-28T13:00:00Z') })({}, ctx);

  assert.deepEqual(result, { reminders: 4, queued: 2 });
  assert.deepEqual(enqueued, [
    [
      'broadcast.send',
      { reason: 'aviso_reposicao', body: { phone: '11988887777', name: 'Ana', product_name: 'Produto A' } },
      { dedupeKey: 'broadcast:aviso_reposicao:2026-10-28:11988887777:Produto A', maxAttempts: 10 },
    ],
    [
      'broadcast.send',
      { reason: 'aviso_reposicao', body: { phone: '5521977776666', name: 'Bruno', product_name: 'Produto B' } },
      { dedupeKey: 'broadcast:aviso_reposicao:2026-10-28:5521977776666:Produto B', maxAttempts: 10 },
    ],
  ]);
});
