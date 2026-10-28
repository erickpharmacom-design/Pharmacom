import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export interface AlertReadsState {
  signatures: string[];
  /** false = primeira vez do usuário: tudo o que estiver na tela começa como lido. */
  seeded: boolean;
}

/** Marca gravada na primeira leitura do usuário (mesmo valor do backend). */
export const SEED_SIGNATURE = '__seed__';

const post = async (path: string, body: unknown, fallbackError: string) => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || fallbackError);
  return data;
};

/** Pontos de atenção que o usuário logado já marcou como lidos (vale em qualquer aparelho). */
export const getAlertReads = async (): Promise<AlertReadsState> => {
  const data = await post('/alerts/get_reads', {}, 'Falha ao carregar os pontos de atenção lidos.');
  const signatures = Array.isArray(data?.signatures) ? data.signatures.filter((item): item is string => typeof item === 'string') : [];
  return { signatures, seeded: data?.seeded === true };
};

export const markAlertsRead = async (signatures: string[]): Promise<void> => {
  // O backend aceita até 50 por chamada.
  for (let start = 0; start < signatures.length; start += 50) {
    await post('/alerts/mark_read', { signatures: signatures.slice(start, start + 50) }, 'Falha ao marcar como lido.');
  }
};
