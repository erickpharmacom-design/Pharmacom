export interface TtlCache {
  get<T>(key: string, ttlMs: number, load: () => Promise<T>, options?: { fresh?: boolean }): Promise<T>;
}

interface Entry {
  value: unknown;
  expiresAt: number;
}

// Cache em memória por processo. Requisições iguais em andamento compartilham a
// mesma Promise (single-flight), então N usuários abrindo a tela juntos geram uma
// única consulta ao banco. Erros não são guardados.
export function createTtlCache({ maxEntries = 500, now = Date.now } = {}): TtlCache {
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<unknown>>();

  const store = (key: string, value: unknown, ttlMs: number) => {
    entries.delete(key);
    entries.set(key, { value, expiresAt: now() + ttlMs });
    if (entries.size > maxEntries) {
      entries.delete(entries.keys().next().value as string);
    }
  };

  return {
    async get<T>(key: string, ttlMs: number, load: () => Promise<T>, { fresh = false } = {}) {
      const cached = entries.get(key);
      if (!fresh && cached && cached.expiresAt > now()) {
        return cached.value as T;
      }

      const pending = inflight.get(key);
      if (pending) return pending as Promise<T>;

      const request = load()
        .then((value) => {
          store(key, value, ttlMs);
          return value;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, request);
      return request;
    },
  };
}
