import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';
import { CARRIERS, type Carrier } from '@/utils/carrier';

export interface StateCarrier {
  state: string;
  carrier: Carrier;
}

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

const readItems = (data: Record<string, unknown> | null): StateCarrier[] =>
  (Array.isArray(data?.items) ? data.items : [])
    .filter((item): item is StateCarrier =>
      Boolean(item) && typeof item.state === 'string' && (CARRIERS as readonly string[]).includes(item.carrier))
    .map((item) => ({ state: item.state, carrier: item.carrier }));

/** Transportadora configurada para cada estado (tela Envios). */
export const getStateCarriers = async (): Promise<StateCarrier[]> =>
  readItems(await post('/shipping/get_state_carriers', {}, 'Falha ao carregar a configuração de envios.'));

export const saveStateCarriers = async (items: StateCarrier[]): Promise<StateCarrier[]> =>
  readItems(await post('/shipping/save_state_carriers', { items }, 'Falha ao salvar a configuração de envios.'));
