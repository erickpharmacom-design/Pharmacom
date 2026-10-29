import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgAlertReads, SEED_SIGNATURE } from '../../src/alerts/alert-reads.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

const USER_A = '00000000-0000-0000-0000-00000000000a';
const USER_B = '00000000-0000-0000-0000-00000000000b';

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());
beforeEach(async () => {
  if (url) await pool.query('truncate hub.alert_reads');
});

test('leituras são por usuário e a primeira marcação fica registrada', { skip }, async () => {
  const reads = createPgAlertReads(pool);
  assert.deepEqual(await reads.list(USER_A), { signatures: [], seeded: false, history: [] });

  await reads.mark(USER_A, [{ signature: SEED_SIGNATURE }, { signature: 'stock-out:3' }, { signature: 'stock-out:3' }]);
  await reads.mark(USER_A, [{ signature: 'balance-low:80', label: 'Saldo baixo', detail: 'Recarregue', value: 'R$ 80,00' }]);
  const listed = await reads.list(USER_A);
  assert.equal(listed.seeded, true);
  assert.deepEqual(listed.signatures.sort(), ['balance-low:80', 'stock-out:3']);
  assert.equal(listed.history.length, 1);
  assert.deepEqual({ ...listed.history[0], readAt: undefined }, {
    signature: 'balance-low:80', label: 'Saldo baixo', detail: 'Recarregue', value: 'R$ 80,00', readAt: undefined,
  });
  assert.deepEqual(await reads.list(USER_B), { signatures: [], seeded: false, history: [] });
});

test('limpa leituras antigas, mas mantém a marca da primeira leitura', { skip }, async () => {
  const reads = createPgAlertReads(pool);
  await reads.mark(USER_A, [{ signature: SEED_SIGNATURE }, { signature: 'stock-min:1', label: 'Mínimo' }]);
  await pool.query("update hub.alert_reads set read_at = now() - interval '120 days' where user_id = $1", [USER_A]);
  await reads.mark(USER_A, [{ signature: 'stock-min:2' }]);
  const listed = await reads.list(USER_A);
  assert.deepEqual(listed.signatures, ['stock-min:2']);
  assert.equal(listed.seeded, true);
});

test('limpar de novo mantém o texto já guardado e atualiza a hora', { skip }, async () => {
  const reads = createPgAlertReads(pool);
  await reads.mark(USER_A, [{ signature: 'stock-out:3', label: 'Esgotados', value: '3' }]);
  await pool.query("update hub.alert_reads set read_at = now() - interval '1 day'");
  await reads.mark(USER_A, [{ signature: 'stock-out:3' }]);
  const [item] = (await reads.list(USER_A)).history;
  assert.equal(item.label, 'Esgotados');
  assert.ok(Date.now() - new Date(item.readAt).getTime() < 60_000);
});
