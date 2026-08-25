import {
  backendClientId,
  fetchWithAuth,
  getAccessToken,
  getErrorMessage,
  notifyUnauthorized,
  websiteBackendHost
} from '@/lib/api';
import { normalizeOptionalDate } from '@/utils/payloadGuards';

const DEFAULT_GET_ACTIVE_ATHLETES_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_active_athletes';
const GET_ACTIVE_ATHLETES_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/get_active_athletes`
  : DEFAULT_GET_ACTIVE_ATHLETES_ENDPOINT;

const DEFAULT_CREATE_ATHLETE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_athlete';
const CREATE_ATHLETE_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/create_athlete`
  : DEFAULT_CREATE_ATHLETE_ENDPOINT;

const DEFAULT_UPDATE_ATHLETE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/update_athlete';
const UPDATE_ATHLETE_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/update_athlete`
  : DEFAULT_UPDATE_ATHLETE_ENDPOINT;

const DEFAULT_DELETE_ATHLETE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/delete_athlete';
const DELETE_ATHLETE_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/delete_athlete`
  : DEFAULT_DELETE_ATHLETE_ENDPOINT;

const DEFAULT_GET_ATHLETE_LEADS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_athlete_leads';
const GET_ATHLETE_LEADS_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/get_athlete_leads`
  : DEFAULT_GET_ATHLETE_LEADS_ENDPOINT;

const DEFAULT_CREATE_ATHLETE_LEAD_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_athlete_lead';
const CREATE_ATHLETE_LEAD_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/create_athlete_lead`
  : DEFAULT_CREATE_ATHLETE_LEAD_ENDPOINT;

const DEFAULT_UPDATE_ATHLETE_LEAD_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/update_athlete_lead';
const UPDATE_ATHLETE_LEAD_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/update_athlete_lead`
  : DEFAULT_UPDATE_ATHLETE_LEAD_ENDPOINT;

const DEFAULT_DELETE_ATHLETE_LEAD_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/delete_athlete_lead';
const DELETE_ATHLETE_LEAD_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/contacts/delete_athlete_lead`
  : DEFAULT_DELETE_ATHLETE_LEAD_ENDPOINT;

export interface Athlete {
  id: string;
  name: string;
  brands: string[];
  totalBarterCost: number;
  sponsorshipDueDate: string | null;
  quantityDelivered: number;
  salesGenerated: number;
  ordersGenerated: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAthleteInput {
  name: string;
  brands: string[];
  totalBarterCost: number;
  sponsorshipDueDate: string | null;
}

export interface AthleteLead {
  id: string;
  athleteId: string;
  athleteName: string;
  phone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAthleteLeadInput {
  athleteId: string;
  phone: string;
}

export interface UpdateAthleteLeadInput {
  id: string;
  athleteId: string;
  phone: string;
  isActive: boolean;
}

const requestWithAthletesMiddleware = async ({
  endpoint,
  body
}: {
  endpoint: string;
  body: BodyInit;
}) => {
  if (!backendClientId) {
    throw new Error('Configuração do serviço indisponível. Tente novamente em instantes.');
  }

  const accessToken = getAccessToken();
  if (!accessToken) {
    notifyUnauthorized();
    throw new Error('Sessão encerrada. Faça login novamente.');
  }

  const response = await fetchWithAuth(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId,
      Authorization: `Bearer ${accessToken}`
    },
    body
  });

  if (response.status === 401) {
    notifyUnauthorized();
    throw new Error('Sessão encerrada. Faça login novamente.');
  }

  return response;
};

const extractRecordList = (
  data: unknown,
  nestedArrayKeys: string[] = []
): Record<string, unknown>[] | null => {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (!data || typeof data !== 'object') return null;

  const source = data as Record<string, unknown>;
  if (Array.isArray(source.body)) return source.body as Record<string, unknown>[];
  if (Array.isArray(source.payload)) return source.payload as Record<string, unknown>[];

  const returned = source.return;
  if (Array.isArray(returned)) return returned as Record<string, unknown>[];
  if (returned && typeof returned === 'object') {
    const returnedValue = returned as Record<string, unknown>;
    for (const key of nestedArrayKeys) {
      if (Array.isArray(returnedValue[key])) return returnedValue[key] as Record<string, unknown>[];
    }
    if (Array.isArray(returnedValue.items)) return returnedValue.items as Record<string, unknown>[];
  }

  return null;
};

const stripDigits = (value: string) => value.replace(/\D/g, '');

const pickString = (record: Record<string, unknown>, keys: string[]): string => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const pickStringArray = (record: Record<string, unknown>, keys: string[]): string[] => {
  for (const key of keys) {
    const value = record[key];
    if (Array.isArray(value)) {
      const items = value
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim());
      if (items.length) return items;
    }
    if (typeof value === 'string' && value.trim()) return [value.trim()];
  }
  return [];
};

const pickNumber = (record: Record<string, unknown>, keys: string[]): number => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
};

const pickDate = (record: Record<string, unknown>, keys: string[]): string | null => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 10);
  }
  return null;
};

/**
 * Nomes de campo defensivos: get_active_athletes ainda não tinha nenhum
 * registro real para conferir o formato exato de resposta quando isso foi
 * escrito, então aceitamos as variações mais prováveis (inclusive as usadas
 * em create_athlete, como product_brands/barter_total_cost) até confirmarmos
 * com um registro real.
 */
const mapAthleteRecord = (record: Record<string, unknown>): Athlete => ({
  id: String(record.id ?? record.athlete_id ?? ''),
  name: pickString(record, ['name', 'athlete_name', 'full_name', 'nome']),
  brands: pickStringArray(record, ['product_brands', 'brands', 'brand', 'marcas', 'marca']),
  totalBarterCost: pickNumber(record, [
    'barter_total_cost',
    'total_barter_cost',
    'custo_total_permuta',
    'custo_permuta'
  ]),
  sponsorshipDueDate: pickDate(record, [
    'sponsorship_expiration_date',
    'sponsorship_due_date',
    'due_date',
    'data_vencimento'
  ]),
  quantityDelivered: pickNumber(record, [
    'quantity_delivered',
    'products_delivered',
    'quantidade_entregue',
    'quantidade_produtos_entregues'
  ]),
  salesGenerated: pickNumber(record, ['sales_generated', 'vendas_geradas']),
  ordersGenerated: pickNumber(record, [
    'orders_generated_count',
    'orders_generated',
    'pedidos_gerados',
    'numero_pedidos_gerados'
  ]),
  isActive: record.is_active !== false,
  createdAt: pickString(record, ['created_at']),
  updatedAt: pickString(record, ['updated_at'])
});

export const listAthletes = async (): Promise<Athlete[]> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: GET_ACTIVE_ATHLETES_ENDPOINT,
    body: JSON.stringify({})
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['athletes']);

  if (!response.ok || !records) {
    throw new Error(getErrorMessage(data) || 'Falha ao listar atletas ativos.');
  }

  return records
    .filter((record) => record.is_active !== false)
    .map(mapAthleteRecord)
    .filter((athlete) => athlete.id);
};

export const createAthlete = async (input: CreateAthleteInput): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: CREATE_ATHLETE_ENDPOINT,
    body: JSON.stringify({
      p_name: input.name,
      p_product_brands: input.brands,
      p_barter_total_cost: input.totalBarterCost,
      p_sponsorship_expiration_date: normalizeOptionalDate(input.sponsorshipDueDate),
      p_is_active: true
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(payload?.message || data?.message || 'Falha ao criar atleta.');
  }
};

export const updateAthlete = async (id: string, input: CreateAthleteInput): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: UPDATE_ATHLETE_ENDPOINT,
    body: JSON.stringify({
      p_athlete_id: id,
      p_name: input.name,
      p_product_brands: JSON.stringify(input.brands),
      p_barter_total_cost: input.totalBarterCost.toFixed(2),
      p_sponsorship_expiration_date: normalizeOptionalDate(input.sponsorshipDueDate),
      p_is_active: 'true'
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(payload?.message || data?.message || 'Falha ao atualizar atleta.');
  }
};

export const deleteAthlete = async (id: string): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: DELETE_ATHLETE_ENDPOINT,
    body: JSON.stringify({
      athlete_id: id
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(payload?.message || data?.message || 'Falha ao remover atleta.');
  }
};

const mapAthleteLeadRecord = (record: Record<string, unknown>): AthleteLead => ({
  id: String(record.id ?? record.lead_id ?? ''),
  athleteId: String(record.athlete_id ?? record.athleteId ?? ''),
  athleteName: pickString(record, ['athlete_name', 'athleteName', 'name']),
  phone: pickString(record, ['phone', 'telefone']),
  isActive: record.is_active !== false,
  createdAt: pickString(record, ['created_at']),
  updatedAt: pickString(record, ['updated_at'])
});

export const listAthleteLeads = async (): Promise<AthleteLead[]> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: GET_ATHLETE_LEADS_ENDPOINT,
    body: JSON.stringify({})
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['leads', 'athlete_leads']);

  if (!response.ok || !records) {
    throw new Error(getErrorMessage(data) || 'Falha ao listar leads dos atletas.');
  }

  return records
    .filter((record) => record.is_active !== false)
    .map(mapAthleteLeadRecord)
    .filter((lead) => lead.id && lead.athleteId);
};

export const createAthleteLead = async (input: CreateAthleteLeadInput): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: CREATE_ATHLETE_LEAD_ENDPOINT,
    body: JSON.stringify({
      p_athlete_id: input.athleteId,
      p_phone: stripDigits(input.phone)
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(payload?.message || data?.message || 'Falha ao cadastrar lead.');
  }
};

export const updateAthleteLead = async (input: UpdateAthleteLeadInput): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: UPDATE_ATHLETE_LEAD_ENDPOINT,
    body: JSON.stringify({
      p_lead_id: input.id,
      p_athlete_id: input.athleteId,
      p_phone: stripDigits(input.phone),
      p_is_active: input.isActive ? 'true' : 'false'
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(payload?.message || data?.message || 'Falha ao atualizar lead.');
  }
};

export const deactivateAthleteLead = async (id: string): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: DELETE_ATHLETE_LEAD_ENDPOINT,
    body: JSON.stringify({
      p_lead_id: id
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(payload?.message || data?.message || 'Falha ao desativar lead.');
  }
};
