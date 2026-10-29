import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

/** Ponto limpo, com o texto que tinha na hora (o histórico mostra mesmo depois que ele some). */
export interface AlertHistoryItem {
  signature: string;
  label: string;
  detail: string | null;
  value: string | null;
  readAt: string;
}

export interface AlertReadItem {
  signature: string;
  label?: string;
  detail?: string;
  value?: string;
}

export interface AlertReadsState {
  signatures: string[];
  /** false = primeira vez do usuário: tudo o que estiver na tela começa como lido. */
  seeded: boolean;
  /** Mais recentes primeiro. */
  history: AlertHistoryItem[];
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
  const history = (Array.isArray(data?.history) ? data.history : [])
    .filter((item): item is AlertHistoryItem => Boolean(item) && typeof item.signature === 'string' && typeof item.label === 'string')
    .map((item) => ({
      signature: item.signature,
      label: item.label,
      detail: typeof item.detail === 'string' ? item.detail : null,
      value: typeof item.value === 'string' ? item.value : null,
      readAt: String(item.readAt)
    }));
  return { signatures, seeded: data?.seeded === true, history };
};

export const markAlertsRead = async (items: AlertReadItem[]): Promise<void> => {
  // O backend aceita até 50 por chamada.
  for (let start = 0; start < items.length; start += 50) {
    await post('/alerts/mark_read', { items: items.slice(start, start + 50) }, 'Falha ao limpar.');
  }
};
