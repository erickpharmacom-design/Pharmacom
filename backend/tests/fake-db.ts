type Handler = (sql: string, params: unknown[]) => unknown[] | Error;

export function fakeDb(handler: Handler) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      const result = handler(sql, params);
      if (result instanceof Error) throw result;
      return { rows: result };
    },
  };
}
