import assert from 'node:assert/strict';
import test from 'node:test';
import { poolConfig } from '../src/db.js';

const CA = '-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----\n';

test('verifica o certificado do banco com a CA do Supabase', () => {
  const config = poolConfig('postgresql://user:pass@db.example.supabase.co:5432/postgres', CA);
  assert.deepEqual(config.ssl, { ca: CA, rejectUnauthorized: true });
});

test('remove sslmode da URL para não sobrescrever a verificação', () => {
  const config = poolConfig('postgresql://user:pass@host:5432/postgres?sslmode=require&application_name=hub', CA);
  assert.equal(config.connectionString, 'postgresql://user:pass@host:5432/postgres?application_name=hub');
});

test('mantém limites de conexão e tempo', () => {
  const config = poolConfig('postgresql://user:pass@host:5432/postgres', CA);
  assert.equal(config.max, 10);
  assert.equal(config.connectionTimeoutMillis, 5_000);
  assert.equal(config.statement_timeout, 5_000);
});
