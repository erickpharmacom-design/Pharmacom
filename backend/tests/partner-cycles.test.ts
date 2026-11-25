import assert from 'node:assert/strict';
import test from 'node:test';
import { createPartnerCyclesHandler, PARTNER_CYCLES_CRON } from '../src/partners/partner-cycles.job.js';
import type { Rpc } from '../src/db/rpc.js';

test('virada do ciclo da permuta chama a função do banco e roda logo após a meia-noite', async () => {
  const calls: string[] = [];
  const rpc = (async (fn: string) => {
    calls.push(fn);
    return { success: true, renewed: 2 };
  }) as unknown as Rpc;
  const result = await createPartnerCyclesHandler({ rpc })({}, {} as never);
  assert.deepEqual(calls, ['contacts.renew_partner_agreements']);
  assert.deepEqual(result, { success: true, renewed: 2 });
  assert.equal(PARTNER_CYCLES_CRON, '10 0 * * *');
});
