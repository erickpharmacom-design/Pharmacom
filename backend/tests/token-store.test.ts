import assert from 'node:assert/strict';
import test from 'node:test';
import { createMelhorEnvioTokenStore } from '../src/melhor-envio/token-store.js';

test('sem a tabela do hub (antes da migration), usa o token do .env', async () => {
  const db = {
    query: async () => {
      throw new Error('relation "hub.integration_tokens" does not exist');
    },
  };
  const store = createMelhorEnvioTokenStore({ db: db as never, envToken: 'env-token', envRefreshToken: null, oauth: null });
  assert.equal(await store.current(), 'env-token');
});

test('token guardado no banco tem prioridade sobre o do .env', async () => {
  const db = { query: async () => ({ rows: [{ access_token: 'db-token', refresh_token: null, expires_at: null }] }) };
  const store = createMelhorEnvioTokenStore({ db: db as never, envToken: 'env-token', envRefreshToken: null, oauth: null });
  assert.equal(await store.current(), 'db-token');
});
