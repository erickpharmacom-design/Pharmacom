import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionValidator } from '../src/auth/session-validator.js';

const FAR = '2099-01-01T00:00:00.000Z';

function recordingRepo(result: { userId: string; expiresAt: string } | null = { userId: 'u-1', expiresAt: FAR }) {
  const tokens: string[] = [];
  return {
    tokens,
    repo: { validate: async (token: string) => { tokens.push(token); return result; } },
  };
}

function clock(start = Date.parse('2026-10-08T10:00:00Z')) {
  let current = start;
  return { now: () => current, advance: (ms: number) => { current += ms; } };
}

test('sessão válida fica em cache durante o TTL', async () => {
  const time = clock();
  const { tokens, repo } = recordingRepo();
  const validator = createSessionValidator(repo, { ttlMs: 60_000, now: time.now });

  assert.equal(await validator.validate('tok'), 'u-1');
  time.advance(59_000);
  assert.equal(await validator.validate('tok'), 'u-1');
  assert.deepEqual(tokens, ['tok']);
});

test('volta ao banco depois do TTL', async () => {
  const time = clock();
  const { tokens, repo } = recordingRepo();
  const validator = createSessionValidator(repo, { ttlMs: 60_000, now: time.now });

  await validator.validate('tok');
  time.advance(60_000);
  await validator.validate('tok');
  assert.equal(tokens.length, 2);
});

test('não guarda sessão inválida', async () => {
  const { tokens, repo } = recordingRepo(null);
  const validator = createSessionValidator(repo);

  assert.equal(await validator.validate('tok'), null);
  assert.equal(await validator.validate('tok'), null);
  assert.equal(tokens.length, 2);
});

test('não mantém em cache além da expiração da sessão', async () => {
  const time = clock();
  const expiresAt = new Date(time.now() + 10_000).toISOString();
  const { tokens, repo } = recordingRepo({ userId: 'u-1', expiresAt });
  const validator = createSessionValidator(repo, { ttlMs: 60_000, now: time.now });

  await validator.validate('tok');
  time.advance(10_000);
  await validator.validate('tok');
  assert.equal(tokens.length, 2);
});

test('forget faz o token ser verificado de novo', async () => {
  const { tokens, repo } = recordingRepo();
  const validator = createSessionValidator(repo);

  await validator.validate('tok');
  validator.forget('tok');
  await validator.validate('tok');
  assert.equal(tokens.length, 2);
});

test('erro do banco é propagado', async () => {
  const validator = createSessionValidator({ validate: async () => { throw new Error('db down'); } });
  await assert.rejects(validator.validate('tok'), /db down/);
});

test('logout durante uma validação em andamento não deixa o token em cache', async () => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const validator = createSessionValidator({
    validate: async () => {
      calls += 1;
      if (calls === 1) await gate;
      return { userId: 'u-1', expiresAt: FAR };
    },
  });

  const pending = validator.validate('tok');
  validator.forget('tok');
  release();
  await pending;
  await validator.validate('tok');
  assert.equal(calls, 2);
});

test('peek só lê o cache, sem ir ao banco', async () => {
  const time = clock();
  const { tokens, repo } = recordingRepo();
  const validator = createSessionValidator(repo, { ttlMs: 60_000, now: time.now });

  assert.equal(validator.peek('tok'), null);
  await validator.validate('tok');
  assert.equal(validator.peek('tok'), 'u-1');
  time.advance(60_001);
  assert.equal(validator.peek('tok'), null);
  assert.deepEqual(tokens, ['tok']);
});

test('forgetUser tira do cache todas as sessões do usuário (desativado)', async () => {
  const { tokens, repo } = recordingRepo();
  const validator = createSessionValidator(repo);
  await validator.validate('tok-a');
  await validator.validate('tok-b');
  validator.forgetUser('u-1');
  assert.equal(validator.peek('tok-a'), null);
  assert.equal(validator.peek('tok-b'), null);
  await validator.validate('tok-a');
  assert.deepEqual(tokens, ['tok-a', 'tok-b', 'tok-a']);
});
