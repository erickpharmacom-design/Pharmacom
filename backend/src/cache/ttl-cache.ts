export interface TtlCache {
  get<T>(key: string, ttlMs: number, load: () => Promise<T>, options?: { fresh?: boolean }): Promise<T>;
  /** Descarta as entradas cujo nome começa com o prefixo (ex.: depois de uma gravação). */
  invalidate(prefix: string): void;
}

interface Entry {
  value: unknown;
  expiresAt: number;
}

// Cache em memória por processo. Requisições iguais em andamento compartilham a
// mesma Promise (single-flight), então N usuários abrindo a tela juntos geram uma
// única consulta ao banco. Erros não são guardados.
export function createTtlCache({ maxEntries = 100, now = Date.now } = {}): TtlCache {
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<unknown>>();
  // Muda a cada invalidate: uma consulta que começou antes não grava o resultado (pode estar velho).
  let epoch = 0;

  const store = (key: string, value: unknown, ttlMs: number) => {
    entries.delete(key);
    entries.set(key, { value, expiresAt: now() + ttlMs });
    if (entries.size <= maxEntries) return;

    // Primeiro libera o que já venceu; só então despeja a entrada válida mais antiga.
    const current = now();
    for (const [entryKey, entry] of entries) {
      if (entry.expiresAt <= current) entries.delete(entryKey);
    }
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
      if (cached && cached.expiresAt <= now()) entries.delete(key);

      const pending = inflight.get(key);
      if (pending) return pending as Promise<T>;

      const startedEpoch = epoch;
      const request = load()
        .then((value) => {
          if (startedEpoch === epoch) store(key, value, ttlMs);
          return value;
        })
        .finally(() => {
          if (inflight.get(key) === request) inflight.delete(key);
        });
      inflight.set(key, request);
      return request;
    },

    invalidate(prefix) {
      epoch += 1;
      for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key);
      for (const key of inflight.keys()) if (key.startsWith(prefix)) inflight.delete(key);
    },
  };
}
