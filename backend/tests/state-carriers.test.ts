import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgStateCarriers } from '../src/shipping/state-carriers.js';

const fakeDb = (rows: Array<{ state: string; carrier: string }>) => {
  const queries: string[] = [];
  const db = {
    query: async (sql: string) => {
      queries.push(sql.trim().split(/\s+/)[0]);
      return { rows };
    },
  };
  return { db: db as never, queries };
};

test('lista os 27 estados: o configurado ou, sem linha, a regra padrão', async () => {
  const { db } = fakeDb([{ state: 'SP', carrier: 'correios' }]);
  const items = await createPgStateCarriers(db).list();
  assert.equal(items.length, 27);
  assert.deepEqual(items.find((item) => item.state === 'SP'), { state: 'SP', carrier: 'correios' });
  assert.deepEqual(items.find((item) => item.state === 'MG'), { state: 'MG', carrier: 'jadlog' });
  assert.deepEqual(items.find((item) => item.state === 'PR'), { state: 'PR', carrier: 'loggi' });
});

test('transportadora do estado aceita nome por extenso e usa cache', async () => {
  const { db, queries } = fakeDb([{ state: 'MG', carrier: 'correios' }]);
  const store = createPgStateCarriers(db);
  assert.equal(await store.carrierFor('Minas Gerais'), 'correios');
  assert.equal(await store.carrierFor('mg'), 'correios');
  assert.equal(queries.length, 1);
});

test('banco fora do ar (ou antes da migration): vale a regra padrão', async () => {
  const db = { query: async () => { throw new Error('relation "hub.state_carriers" does not exist'); } };
  const store = createPgStateCarriers(db as never);
  assert.equal(await store.carrierFor('RJ'), 'jadlog');
  assert.equal(await store.carrierFor('SP'), 'loggi');
});

test('salvar limpa o cache', async () => {
  const { db, queries } = fakeDb([]);
  const store = createPgStateCarriers(db);
  await store.carrierFor('SP');
  await store.save([{ state: 'SP', carrier: 'correios' }], 'user-1');
  await store.carrierFor('SP');
  assert.deepEqual(queries, ['select', 'insert', 'select']);
});
