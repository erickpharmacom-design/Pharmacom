import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createRpc } from '../../src/db/rpc.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(async () => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
  await pool.query(`
    create schema if not exists rpc_test;
    create or replace function rpc_test.lista(p_min int default 0)
      returns table (id bigint, total numeric) language sql as
      $$ select g::bigint, g * 1.5 from generate_series(1, 3) g where g >= p_min $$;
    create or replace function rpc_test.valor(p_payload jsonb)
      returns jsonb language sql as $$ select jsonb_build_object('ok', true, 'echo', p_payload) $$;
    create or replace function rpc_test.numero(p_a bigint, p_b numeric)
      returns numeric language sql as $$ select p_a + p_b $$;
    create or replace function rpc_test.vazia() returns setof int language sql as $$ select 1 where false $$;
  `);
});
after(async () => {
  if (!url) return;
  await pool.query('drop schema if exists rpc_test cascade');
  await pool.end();
});

test('função de lista devolve array de linhas, com números como números', { skip }, async () => {
  const rpc = createRpc(pool);
  assert.deepEqual(await rpc('rpc_test.lista', { p_min: 2 }), [
    { id: 2, total: 3 },
    { id: 3, total: 4.5 },
  ]);
});

test('lista vazia devolve []', { skip }, async () => {
  assert.deepEqual(await createRpc(pool)('rpc_test.vazia'), []);
});

test('função de valor devolve o valor; jsonb passa como objeto', { skip }, async () => {
  const rpc = createRpc(pool);
  assert.deepEqual(await rpc('rpc_test.valor', { p_payload: { value: { a: [1] }, cast: 'jsonb' } }), {
    ok: true,
    echo: { a: [1] },
  });
});

test('texto vira o tipo do parâmetro (como a API REST fazia)', { skip }, async () => {
  assert.equal(await createRpc(pool)('rpc_test.numero', { p_a: '2', p_b: '0.5' }), 2.5);
});

test('parâmetro ausente usa o padrão da função', { skip }, async () => {
  assert.equal(((await createRpc(pool)('rpc_test.lista', { p_min: undefined })) as unknown[]).length, 3);
});

test('função inexistente e nomes inválidos são recusados', { skip }, async () => {
  const rpc = createRpc(pool);
  await assert.rejects(rpc('rpc_test.nao_existe'), /não existe/);
  await assert.rejects(rpc('rpc_test.lista; drop table x'), /inválido/);
  await assert.rejects(rpc('rpc_test.lista', { 'p_min) --': 1 }), /inválido/);
});
