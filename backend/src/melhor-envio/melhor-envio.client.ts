export interface MelhorEnvioClient {
  /** Link (S3 assinado, temporário) do PDF da etiqueta; null se ainda não estiver disponível. */
  labelUrl(orderId: string): Promise<string | null>;
  /** Link da DACE (declaração de conteúdo, o "verso"); null se não houver. */
  daceUrl(orderId: string): Promise<string | null>;
}

export interface MelhorEnvioConfig {
  token: string;
  email: string;
  baseUrl: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

// Mesmas chamadas que o fluxo get_label da Hyperflow fazia.
const isHttpsUrl = (value: string) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

export function createMelhorEnvioClient({
  token,
  email,
  baseUrl,
  fetch: fetchFn = globalThis.fetch,
  timeoutMs = 15_000,
}: MelhorEnvioConfig): MelhorEnvioClient {
  const base = baseUrl.replace(/\/+$/, '');

  const fetchPrintUrl = async (path: string, orderId: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await requestPrintUrl(path, orderId, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  };

  const requestPrintUrl = async (path: string, orderId: string, signal: AbortSignal) => {
    const response = await fetchFn(`${base}/api/v2/me/imprimir/${path}/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'User-Agent': `Pharmacom (${email})`,
      },
      signal,
      // Chamada autenticada: não segue redirecionamento para outro lugar com o token.
      redirect: 'error',
    });

    // 404/422: arquivo não existe ou ainda está sendo gerado (E-PRT-0011).
    if (response.status === 404 || response.status === 422) return null;
    if (!response.ok) throw new Error(`Melhor Envio respondeu ${response.status} em /imprimir/${path}`);

    const body = (await response.json().catch(() => null)) as unknown;
    const url = typeof body === 'string' ? body : (body as { url?: unknown } | null)?.url;
    // O link vai para dentro do HTML da página de impressão: só https válido passa.
    if (typeof url !== 'string' || !isHttpsUrl(url)) {
      throw new Error(`Resposta do Melhor Envio sem URL em /imprimir/${path}`);
    }
    return url;
  };

  return {
    labelUrl: (orderId) => fetchPrintUrl('pdf', orderId),
    daceUrl: (orderId) => fetchPrintUrl('dace/pdf', orderId),
  };
}
