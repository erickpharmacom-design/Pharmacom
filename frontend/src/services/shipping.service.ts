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

// ─── Valor do frete por estado e cidade ───────────────────────────────────────

export interface StateRate {
  uf: string;
  shippingValue: number | null;
  cities: number;
  customCities: number;
}

export interface CityRate {
  city: string;
  shippingValue: number;
  /** Valor próprio (não segue o do estado). */
  custom: boolean;
}

const num = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));

export const getShippingRates = async (): Promise<StateRate[]> => {
  const data = await post('/shipping/get_shipping_rates', {}, 'Falha ao carregar os valores de frete.');
  return (Array.isArray(data?.states) ? data.states : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item.uf === 'string')
    .map((item) => ({
      uf: String(item.uf),
      shippingValue: num(item.shippingValue),
      cities: Number(item.cities) || 0,
      customCities: Number(item.customCities) || 0
    }));
};

export const getCityRates = async (uf: string): Promise<CityRate[]> => {
  const data = await post('/shipping/get_city_rates', { uf }, 'Falha ao carregar as cidades.');
  return (Array.isArray(data?.cities) ? data.cities : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item.city === 'string')
    .map((item) => ({ city: String(item.city), shippingValue: Number(item.shippingValue) || 0, custom: item.custom === true }));
};

export const saveStateRate = async (uf: string, shippingValue: number): Promise<number> => {
  const data = await post('/shipping/save_state_rate', { uf, shipping_value: shippingValue }, 'Falha ao salvar o frete do estado.');
  return Number(data?.updated_cities) || 0;
};

/** shippingValue null: a cidade volta a seguir o valor do estado. */
export const saveCityRate = async (uf: string, city: string, shippingValue: number | null): Promise<void> => {
  await post('/shipping/save_city_rate', { uf, city, shipping_value: shippingValue }, 'Falha ao salvar o frete da cidade.');
};

/** Frete sugerido para a cidade de entrega (o da cidade ou, sem ela, o do estado). */
export const getShippingRate = async (
  uf: string,
  city: string
): Promise<{ shippingValue: number; source: 'city' | 'state' } | null> => {
  const data = await post('/shipping/get_rate', { uf, city }, 'Falha ao consultar o frete.');
  const shippingValue = num(data?.shipping_value);
  if (shippingValue === null) return null;
  return { shippingValue, source: data?.source === 'city' ? 'city' : 'state' };
};
