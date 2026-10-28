import assert from 'node:assert/strict';
import test from 'node:test';
import { createTtlCache } from '../src/cache/ttl-cache.js';

function clock(start = 1_000) {
  let current = start;
  return { now: () => current, advance: (ms: number) => { current += ms; } };
}

function counter<T>(value: T) {
  let calls = 0;
  const load = async () => { calls += 1; return value; };
  return { load, calls: () => calls };
}

test('serve do cache dentro do TTL', async () => {
  const time = clock();
  const cache = createTtlCache({ now: time.now });
  const source = counter('a');

  assert.equal(await cache.get('k', 1_000, source.load), 'a');
  time.advance(999);
  assert.equal(await cache.get('k', 1_000, source.load), 'a');
  assert.equal(source.calls(), 1);
});

test('busca de novo quando o TTL expira', async () => {
  const time = clock();
  const cache = createTtlCache({ now: time.now });
  const source = counter('a');

  await cache.get('k', 1_000, source.load);
  time.advance(1_000);
  await cache.get('k', 1_000, source.load);
  assert.equal(source.calls(), 2);
});

test('chaves diferentes não se misturam', async () => {
  const cache = createTtlCache();
  assert.equal(await cache.get('a', 1_000, async () => 1), 1);
  assert.equal(await cache.get('b', 1_000, async () => 2), 2);
});

test('requisições simultâneas compartilham uma única busca', async () => {
  const cache = createTtlCache();
  let calls = 0;
  let release!: (value: string) => void;
  const load = () => {
    calls += 1;
    return new Promise<string>((resolve) => { release = resolve; });
  };

  const first = cache.get('k', 1_000, load);
  const second = cache.get('k', 1_000, load);
  release('pronto');

  assert.deepEqual(await Promise.all([first, second]), ['pronto', 'pronto']);
  assert.equal(calls, 1);
});

test('erro não fica em cache e a próxima chamada tenta de novo', async () => {
  const cache = createTtlCache();
  let calls = 0;
  const load = async () => {
    calls += 1;
    if (calls === 1) throw new Error('banco fora do ar');
    return 'ok';
  };

  await assert.rejects(cache.get('k', 1_000, load), /banco fora do ar/);
  assert.equal(await cache.get('k', 1_000, load), 'ok');
  assert.equal(calls, 2);
});

test('fresh ignora o valor guardado e atualiza o cache', async () => {
  const cache = createTtlCache();
  let version = 0;
  const load = async () => { version += 1; return version; };

  assert.equal(await cache.get('k', 60_000, load), 1);
  assert.equal(await cache.get('k', 60_000, load, { fresh: true }), 2);
  assert.equal(await cache.get('k', 60_000, load), 2);
});

test('remove a entrada mais antiga ao passar do limite', async () => {
  const cache = createTtlCache({ maxEntries: 2 });
  const source = counter('x');

  await cache.get('a', 60_000, source.load);
  await cache.get('b', 60_000, source.load);
  await cache.get('c', 60_000, source.load);
  await cache.get('a', 60_000, source.load);

  assert.equal(source.calls(), 4);
});

test('entradas vencidas saem antes de despejar uma válida', async () => {
  const time = clock();
  const cache = createTtlCache({ maxEntries: 2, now: time.now });
  const source = counter('x');

  await cache.get('valida', 10_000, source.load);
  await cache.get('curta', 1, source.load);
  time.advance(5);
  await cache.get('nova', 10_000, source.load);
  await cache.get('valida', 10_000, source.load);

  assert.equal(source.calls(), 3);
});

test('invalidate remove as entradas com o prefixo e mantém as outras', async () => {
  const cache = createTtlCache();
  const source = counter('x');

  await cache.get('sales:2026-10-01', 60_000, source.load);
  await cache.get('sales:2026-10-02', 60_000, source.load);
  await cache.get('scoreboard:2026-10-08', 60_000, source.load);
  cache.invalidate('sales:');
  await cache.get('sales:2026-10-01', 60_000, source.load);
  await cache.get('scoreboard:2026-10-08', 60_000, source.load);

  assert.equal(source.calls(), 4);
});

test('consulta em andamento durante invalidate não grava dado antigo', async () => {
  const cache = createTtlCache();
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const load = async () => {
    calls += 1;
    if (calls === 1) await gate;
    return calls;
  };

  const old = cache.get('sales:x', 60_000, load);
  cache.invalidate('sales:');
  release();
  await old;
  assert.equal(await cache.get('sales:x', 60_000, load), 2);
});
