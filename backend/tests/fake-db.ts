type Handler = (sql: string, params: unknown[]) => unknown[] | Error;

export function fakeDb(handler: Handler) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  let released = 0;
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const result = handler(sql, params);
    if (result instanceof Error) throw result;
    return { rows: result };
  };
  return {
    calls,
    query,
    // Transações usam um cliente do pool: as consultas dele caem na mesma lista de calls.
    connect: async () => ({ query, release: () => { released += 1; } }),
    released: () => released,
  };
}
