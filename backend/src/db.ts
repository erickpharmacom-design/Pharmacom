import pg from 'pg';

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    // O certificado do Supabase não está na cadeia padrão do Node; a conexão segue criptografada.
    ssl: { rejectUnauthorized: false },
  });

  // Sem este listener, erro em conexão ociosa derruba o processo.
  pool.on('error', (error) => console.error('[pg] erro em conexão ociosa:', error.message));
  return pool;
}
