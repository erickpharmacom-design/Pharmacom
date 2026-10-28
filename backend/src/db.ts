import { readFileSync } from 'node:fs';
import pg from 'pg';

// CA raiz pública do Supabase (Dashboard → Database → SSL, "Supabase Root 2021 CA").
const SUPABASE_CA_PATH = new URL('../certs/supabase-ca.crt', import.meta.url);

export function poolConfig(databaseUrl: string, ca: string): pg.PoolConfig {
  // sslmode na URL faria o pg ignorar o objeto ssl abaixo (e a CA).
  const url = new URL(databaseUrl);
  url.searchParams.delete('sslmode');

  return {
    connectionString: url.toString(),
    // Medido em 2026-10-08: as consultas do dashboard levam < 0,5 s mesmo com 7 anos de período,
    // então 5 s de timeout sobra; 10 conexões aguentam a tela Início de vários usuários juntos.
    max: 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    // A conexão leva senhas de usuários: verificar o certificado do servidor.
    ssl: { ca, rejectUnauthorized: true },
  };
}

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool(poolConfig(databaseUrl, readFileSync(SUPABASE_CA_PATH, 'utf8')));

  // Sem este listener, erro em conexão ociosa derruba o processo.
  pool.on('error', (error) => console.error('[pg] erro em conexão ociosa:', error.message));
  return pool;
}
