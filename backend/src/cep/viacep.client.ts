export interface CepAddress {
  cep: string;
  logradouro: string;
  complemento: string;
  bairro: string;
  localidade: string;
  uf: string;
}

export interface CepClient {
  /** Endereço do CEP (8 dígitos); null se o CEP não existir. */
  lookup(cep: string): Promise<CepAddress | null>;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// ViaCEP: serviço público e gratuito, mesmo formato de campos que o front já lê.
export function createViaCepClient({
  fetch: fetchFn = globalThis.fetch,
  timeoutMs = 8_000,
}: { fetch?: typeof fetch; timeoutMs?: number } = {}): CepClient {
  return {
    async lookup(cep) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchFn(`https://viacep.com.br/ws/${cep}/json/`, {
          signal: controller.signal,
          redirect: 'error',
        });
        if (!response.ok) throw new Error(`ViaCEP respondeu ${response.status}`);

        const data = (await response.json()) as Record<string, unknown>;
        if (data.erro) return null;
        return {
          cep: text(data.cep),
          logradouro: text(data.logradouro),
          complemento: text(data.complemento),
          bairro: text(data.bairro),
          localidade: text(data.localidade),
          uf: text(data.uf),
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
