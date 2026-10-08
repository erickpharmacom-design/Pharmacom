import {
  dashboardWebsiteHost,
  backendClientId,
  fetchWithAuth,
  getAccessToken,
  getErrorMessage,
  notifyUnauthorized,
  usesOwnDashboardApi,
  partnersWebsiteHost
} from '@/lib/api';
import { freshHeaders } from '@/lib/freshRequests';
import { normalizeOptionalDate } from '@/utils/payloadGuards';

const DEFAULT_GET_ACTIVE_ATHLETES_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_active_athletes';
const GET_ACTIVE_ATHLETES_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/get_active_athletes`
  : DEFAULT_GET_ACTIVE_ATHLETES_ENDPOINT;

const DEFAULT_CREATE_ATHLETE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_athlete';
const CREATE_ATHLETE_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/create_athlete`
  : DEFAULT_CREATE_ATHLETE_ENDPOINT;

const DEFAULT_CREATE_PARTNER_WITH_PRODUCTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_partner_with_products';
const CREATE_PARTNER_WITH_PRODUCTS_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/create_partner_with_products`
  : DEFAULT_CREATE_PARTNER_WITH_PRODUCTS_ENDPOINT;

const DEFAULT_UPDATE_ATHLETE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/update_athlete';
const UPDATE_ATHLETE_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/update_athlete`
  : DEFAULT_UPDATE_ATHLETE_ENDPOINT;

const DEFAULT_UPDATE_PARTNER_WITH_PRODUCTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/update_partner_with_products';
const UPDATE_PARTNER_WITH_PRODUCTS_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/update_partner_with_products`
  : DEFAULT_UPDATE_PARTNER_WITH_PRODUCTS_ENDPOINT;

const DEFAULT_DELETE_ATHLETE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/delete_athlete';
const DELETE_ATHLETE_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/delete_athlete`
  : DEFAULT_DELETE_ATHLETE_ENDPOINT;

const DEFAULT_GET_ATHLETE_LEADS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_athlete_leads';
const GET_ATHLETE_LEADS_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/get_athlete_leads`
  : DEFAULT_GET_ATHLETE_LEADS_ENDPOINT;

const DEFAULT_CREATE_ATHLETE_LEAD_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_athlete_lead';
const CREATE_ATHLETE_LEAD_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/create_athlete_lead`
  : DEFAULT_CREATE_ATHLETE_LEAD_ENDPOINT;

const DEFAULT_UPDATE_ATHLETE_LEAD_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/update_athlete_lead';
const UPDATE_ATHLETE_LEAD_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/update_athlete_lead`
  : DEFAULT_UPDATE_ATHLETE_LEAD_ENDPOINT;

const DEFAULT_DELETE_ATHLETE_LEAD_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/delete_athlete_lead';
const DELETE_ATHLETE_LEAD_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/delete_athlete_lead`
  : DEFAULT_DELETE_ATHLETE_LEAD_ENDPOINT;

const DEFAULT_GET_ATHLETES_PERFORMANCE_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_athletes_performance';
const GET_ATHLETES_PERFORMANCE_ENDPOINT = dashboardWebsiteHost
  ? `${dashboardWebsiteHost}/contacts/get_athletes_performance`
  : DEFAULT_GET_ATHLETES_PERFORMANCE_ENDPOINT;

const DEFAULT_GET_ATHLETE_ACQUISITION_SALES_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_athlete_acquisition_sales';
const GET_ATHLETE_ACQUISITION_SALES_ENDPOINT = dashboardWebsiteHost
  ? `${dashboardWebsiteHost}/contacts/get_athlete_acquisition_sales`
  : DEFAULT_GET_ATHLETE_ACQUISITION_SALES_ENDPOINT;

const DEFAULT_GET_SALE_PARTNER_LINK_CONTEXT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_sale_partner_link_context';
const GET_SALE_PARTNER_LINK_CONTEXT_ENDPOINT = dashboardWebsiteHost
  ? `${dashboardWebsiteHost}/contacts/get_sale_partner_link_context`
  : DEFAULT_GET_SALE_PARTNER_LINK_CONTEXT_ENDPOINT;

const DEFAULT_LINK_SALE_TO_PARTNER_MANUAL_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/link_sale_to_partner_manual';
const LINK_SALE_TO_PARTNER_MANUAL_ENDPOINT = dashboardWebsiteHost
  ? `${dashboardWebsiteHost}/contacts/link_sale_to_partner_manual`
  : DEFAULT_LINK_SALE_TO_PARTNER_MANUAL_ENDPOINT;

const DEFAULT_GET_CLIENT_SALE_ORDERS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_client_sale_orders';
const GET_CLIENT_SALE_ORDERS_ENDPOINT = dashboardWebsiteHost
  ? `${dashboardWebsiteHost}/contacts/get_client_sale_orders`
  : DEFAULT_GET_CLIENT_SALE_ORDERS_ENDPOINT;

export type PartnerProfileType = 'athlete' | 'influencer';

const normalizeProfileType = (value: unknown): PartnerProfileType =>
  value === 'influencer' ? 'influencer' : 'athlete';

export interface Athlete {
  id: string;
  name: string;
  profileType: PartnerProfileType;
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
  profileType: PartnerProfileType;
  brands: string[];
  totalBarterCost: number;
  sponsorshipDueDate: string | null;
}

export interface CreatePartnerWithProductsInput extends CreateAthleteInput {
  sponsorshipDueDate: string;
  productReceivedDate: string;
  items: Array<{ productId: string; quantity: number }>;
  userId?: string;
}

export interface UpdatePartnerWithProductsInput extends CreateAthleteInput {
  partnerId: string;
  sponsorshipDueDate: string;
  productReceivedDate: string;
  newItems: Array<{ productId: string; quantity: number }>;
  userId?: string;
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

export interface AthletePerformanceRecord {
  athleteId: string;
  athleteName: string;
  profileType: PartnerProfileType;
  productBrands: string[];
  leadsCount: number;
  acquisitionSalesCount: number;
  conversionRate: number;
  acquisitionSalesAmount: number;
}

export interface AthleteAcquisitionSaleProduct {
  saleOrderItemId: string;
  productId: string;
  productName: string;
  brandId: string;
  brandName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface AthleteAcquisitionSale {
  attributionId: string;
  athleteId: string;
  saleOrderId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  soldAt: string;
  saleDate: string | null;
  saleAmount: number;
  productsCount: number;
  totalItems: number;
  products: AthleteAcquisitionSaleProduct[];
}

export interface EligiblePartner {
  partnerId: string;
  name: string;
  profileType: PartnerProfileType;
  productBrands: string[];
}

export interface SalePartnerLinkContext {
  success: boolean;
  saleOrderId: string;
  canLink: boolean;
  alreadyLinked: boolean;
  reason: string | null;
  sale: { amount: number; isPaid: boolean; soldAt: string } | null;
  client: { id: string; name: string; phone: string } | null;
  partner: { id: string; name: string; profileType: PartnerProfileType } | null;
  attribution: { id: string; source: string } | null;
  eligiblePartners: EligiblePartner[];
  previousAcquisitionSaleOrderId: string | null;
}

export interface LinkSaleToPartnerResult {
  success: boolean;
  linked: boolean;
  alreadyLinked: boolean;
  reason: string | null;
  partnerId: string | null;
  partnerName: string | null;
  profileType: PartnerProfileType | null;
  saleOrderId: string;
  attributionId: string | null;
  saleAmount: number | null;
  soldAt: string | null;
  firstSaleOrderId: string | null;
  attributionType: string | null;
}

export interface ClientSaleOrderSummary {
  saleOrderId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  soldAt: string | null;
  createdAt: string | null;
  amount: number;
  isPaid: boolean;
  alreadyLinked: boolean;
  productsCount: number;
  orderStatus: string;
  products: AthleteAcquisitionSaleProduct[];
}

const requestWithAthletesMiddleware = async ({
  endpoint,
  body,
  extraHeaders = {}
}: {
  endpoint: string;
  body: BodyInit;
  extraHeaders?: Record<string, string>;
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
      Authorization: `Bearer ${accessToken}`,
      ...extraHeaders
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

const readRecordOrNull = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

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
  profileType: normalizeProfileType(record.profile_type),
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
    throw new Error(getErrorMessage(data) || 'Falha ao listar parceiros ativos.');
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
      p_is_active: true,
      p_profile_type: input.profileType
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
    throw new Error(payload?.message || data?.message || 'Falha ao criar parceiro.');
  }

};

/**
 * Motivos retornados por create/update_partner_with_products. `message` do
 * backend tem prioridade quando presente (ver resolvePartnerWithProductsErrorMessage).
 */
const PARTNER_WITH_PRODUCTS_ERROR_MESSAGES: Record<string, string> = {
  partner_not_found: 'Parceiro não encontrado.',
  product_received_date_required: 'Informe a data de retirada dos produtos.',
  sponsorship_expiration_date_required: 'Informe a data de vencimento do patrocínio.',
  invalid_sponsorship_period: 'A data de vencimento do patrocínio não pode ser anterior à data de retirada dos produtos.',
  barter_total_below_paid: 'O custo total da permuta não pode ser menor que o valor já pago ao parceiro.',
  invalid_items_json: 'Não foi possível enviar os produtos selecionados. Tente novamente.',
  product_not_found: 'Um dos produtos selecionados não foi encontrado.',
  product_not_available: 'Um dos produtos selecionados não está disponível.',
  insufficient_stock: 'O estoque de um dos produtos foi alterado. Atualize os produtos e tente novamente.'
};

const resolvePartnerWithProductsErrorMessage = (
  reason: string | undefined,
  explicitMessage: unknown,
  overrides: Record<string, string>,
  fallback: string
): string => {
  if (typeof explicitMessage === 'string' && explicitMessage.trim()) return explicitMessage;
  if (reason && overrides[reason]) return overrides[reason];
  if (reason && PARTNER_WITH_PRODUCTS_ERROR_MESSAGES[reason]) return PARTNER_WITH_PRODUCTS_ERROR_MESSAGES[reason];
  return fallback;
};

/**
 * Cria parceiro, acordo e entrega de produtos em uma única transação no backend.
 * Se o estoque ou qualquer outra etapa falhar, nada é persistido.
 */
export const createPartnerWithProducts = async (input: CreatePartnerWithProductsInput): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: CREATE_PARTNER_WITH_PRODUCTS_ENDPOINT,
    body: JSON.stringify({
      p_name: input.name,
      p_profile_type: input.profileType,
      p_product_brands: input.brands,
      p_barter_total_cost: input.totalBarterCost,
      p_product_received_date: normalizeOptionalDate(input.productReceivedDate),
      p_sponsorship_expiration_date: normalizeOptionalDate(input.sponsorshipDueDate),
      p_items: input.items.map((item) => ({ product_id: Number(item.productId), quantity: item.quantity })),
      p_user_id: input.userId ?? ''
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        reason?: string;
        message?: string;
        payload?: Array<{ success?: boolean; reason?: string; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    const reason = payload?.reason || data?.reason;
    throw new Error(
      resolvePartnerWithProductsErrorMessage(
        reason,
        payload?.message ?? data?.message,
        { items_total_exceeds_agreement: 'O custo dos produtos selecionados não pode ser maior que o custo total da permuta.' },
        'Não foi possível criar o parceiro com os produtos selecionados.'
      )
    );
  }
};

/** Atualiza o parceiro e registra somente os novos produtos em uma única transação. */
export const updatePartnerWithProducts = async (input: UpdatePartnerWithProductsInput): Promise<void> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: UPDATE_PARTNER_WITH_PRODUCTS_ENDPOINT,
    body: JSON.stringify({
      p_partner_id: input.partnerId,
      p_name: input.name,
      p_product_brands: input.brands,
      p_barter_total_cost: input.totalBarterCost,
      p_product_received_date: normalizeOptionalDate(input.productReceivedDate),
      p_sponsorship_expiration_date: normalizeOptionalDate(input.sponsorshipDueDate),
      p_new_items: input.newItems.map((item) => ({ product_id: Number(item.productId), quantity: item.quantity })),
      p_user_id: input.userId ?? ''
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        reason?: string;
        message?: string;
        payload?: Array<{ success?: boolean; reason?: string; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    const reason = payload?.reason || data?.reason;
    throw new Error(
      resolvePartnerWithProductsErrorMessage(
        reason,
        payload?.message ?? data?.message,
        { items_total_exceeds_agreement: 'O custo dos produtos selecionados não pode ser maior que o saldo disponível da permuta.' },
        'Não foi possível atualizar o parceiro com os produtos selecionados.'
      )
    );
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
      // p_profile_type: input.profileType — update_athlete ainda não tem suporte
      // confirmado para alterar o tipo do parceiro. Quando o backend passar a
      // aceitar esse parâmetro, inclua a linha acima (o valor já está disponível
      // em input.profileType) e libere a edição no formulário.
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
    throw new Error(payload?.message || data?.message || 'Falha ao atualizar parceiro.');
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
    throw new Error(payload?.message || data?.message || 'Falha ao remover parceiro.');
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
    throw new Error(getErrorMessage(data) || 'Falha ao listar leads dos parceiros.');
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

const mapAthletePerformanceRecord = (record: Record<string, unknown>): AthletePerformanceRecord | null => {
  const athleteName = pickString(record, ['athlete_name', 'name', 'nome']);
  if (!athleteName) return null;

  return {
    athleteId: String(record.athlete_id ?? record.id ?? athleteName),
    athleteName,
    profileType: normalizeProfileType(record.profile_type),
    productBrands: pickStringArray(record, ['product_brands', 'brands', 'marcas']),
    leadsCount: pickNumber(record, ['leads_count', 'leads']),
    acquisitionSalesCount: pickNumber(record, ['acquisition_sales_count', 'sales_count']),
    conversionRate: pickNumber(record, ['conversion_rate', 'conversao']),
    acquisitionSalesAmount: pickNumber(record, ['acquisition_sales_amount', 'sales_amount']),
  };
};

const mapAthleteAcquisitionSaleProduct = (record: Record<string, unknown>): AthleteAcquisitionSaleProduct => ({
  saleOrderItemId: String(record.sale_order_item_id ?? ''),
  productId: String(record.product_id ?? ''),
  productName: pickString(record, ['product_name', 'name']),
  brandId: String(record.brand_id ?? ''),
  brandName: pickString(record, ['brand_name', 'brand']),
  quantity: pickNumber(record, ['quantity']),
  unitPrice: pickNumber(record, ['unit_price']),
  lineTotal: pickNumber(record, ['line_total']),
});

const mapAthleteAcquisitionSale = (record: Record<string, unknown>): AthleteAcquisitionSale | null => {
  const athleteId = String(record.athlete_id ?? '');
  if (!athleteId) return null;

  const products = Array.isArray(record.products)
    ? (record.products as unknown[])
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map(mapAthleteAcquisitionSaleProduct)
    : [];

  return {
    attributionId: String(record.attribution_id ?? ''),
    athleteId,
    saleOrderId: String(record.sale_order_id ?? ''),
    clientId: String(record.client_id ?? ''),
    clientName: pickString(record, ['client_name']),
    clientPhone: pickString(record, ['client_phone', 'attributed_phone']),
    soldAt: pickString(record, ['sold_at']),
    saleDate: pickDate(record, ['sale_date']),
    saleAmount: pickNumber(record, ['sale_amount']),
    productsCount: pickNumber(record, ['products_count']) || products.length,
    totalItems: pickNumber(record, ['total_items']),
    products,
  };
};

export const getAthleteAcquisitionSales = async (): Promise<AthleteAcquisitionSale[]> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: GET_ATHLETE_ACQUISITION_SALES_ENDPOINT,
    body: JSON.stringify({})
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['sales', 'attributions']);

  if (!response.ok || !records) {
    throw new Error(getErrorMessage(data) || 'Falha ao carregar as vendas atribuídas aos parceiros.');
  }

  return records
    .map(mapAthleteAcquisitionSale)
    .filter((sale): sale is AthleteAcquisitionSale => sale !== null)
    .sort((left, right) => (left.soldAt < right.soldAt ? 1 : left.soldAt > right.soldAt ? -1 : 0));
};

export const getAthletesPerformance = async (): Promise<AthletePerformanceRecord[]> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: GET_ATHLETES_PERFORMANCE_ENDPOINT,
    body: JSON.stringify({}),
    extraHeaders: freshHeaders(usesOwnDashboardApi)
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['athletes', 'performance']);

  if (!response.ok || !records) {
    throw new Error(getErrorMessage(data) || 'Falha ao carregar o desempenho dos parceiros.');
  }

  return records
    .map(mapAthletePerformanceRecord)
    .filter((record): record is AthletePerformanceRecord => record !== null)
    .sort((left, right) => right.acquisitionSalesAmount - left.acquisitionSalesAmount);
};

const mapEligiblePartner = (record: Record<string, unknown>): EligiblePartner => ({
  partnerId: String(record.id ?? record.partner_id ?? ''),
  name: pickString(record, ['name', 'partner_name']),
  profileType: normalizeProfileType(record.profile_type),
  productBrands: pickStringArray(record, ['product_brands', 'brands']),
});

const mapSalePartnerLinkContext = (record: Record<string, unknown>): SalePartnerLinkContext => {
  const saleRecord = readRecordOrNull(record.sale);
  const clientRecord = readRecordOrNull(record.client);
  const partnerRecord = readRecordOrNull(record.partner);
  const attributionRecord = readRecordOrNull(record.attribution);
  const eligiblePartnersRaw = Array.isArray(record.eligible_partners) ? record.eligible_partners : [];

  return {
    success: record.success !== false,
    saleOrderId: String(record.sale_order_id ?? ''),
    canLink: record.can_link === true,
    alreadyLinked: record.already_linked === true,
    reason: typeof record.reason === 'string' ? record.reason : null,
    sale: saleRecord
      ? {
          amount: pickNumber(saleRecord, ['amount']),
          isPaid: saleRecord.is_paid === true,
          soldAt: pickString(saleRecord, ['sold_at']),
        }
      : null,
    client: clientRecord
      ? {
          id: String(clientRecord.id ?? ''),
          name: pickString(clientRecord, ['name']),
          phone: pickString(clientRecord, ['phone']),
        }
      : null,
    partner: partnerRecord
      ? {
          id: String(partnerRecord.id ?? ''),
          name: pickString(partnerRecord, ['name']),
          profileType: normalizeProfileType(partnerRecord.profile_type),
        }
      : null,
    attribution: attributionRecord
      ? {
          id: String(attributionRecord.id ?? ''),
          source: pickString(attributionRecord, ['source']),
        }
      : null,
    eligiblePartners: eligiblePartnersRaw
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map(mapEligiblePartner)
      .filter((partner) => partner.partnerId),
    previousAcquisitionSaleOrderId:
      record.previous_acquisition_sale_order_id != null
        ? String(record.previous_acquisition_sale_order_id)
        : null,
  };
};

export const getSalePartnerLinkContext = async (
  saleOrderId: string | number
): Promise<SalePartnerLinkContext> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: GET_SALE_PARTNER_LINK_CONTEXT_ENDPOINT,
    body: JSON.stringify({ p_sale_order_id: String(saleOrderId) })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const record = readRecordOrNull(data);

  if (!response.ok || !record) {
    throw new Error(getErrorMessage(data) || 'Falha ao consultar o parceiro vinculado a esta venda.');
  }

  return mapSalePartnerLinkContext(record);
};

export interface LinkSaleToPartnerOverride {
  reason: string;
}

export const linkSaleToPartnerManual = async (
  saleOrderId: string | number,
  partnerId: string,
  override?: LinkSaleToPartnerOverride
): Promise<LinkSaleToPartnerResult> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: LINK_SALE_TO_PARTNER_MANUAL_ENDPOINT,
    body: JSON.stringify({
      p_sale_order_id: String(saleOrderId),
      p_partner_id: String(partnerId),
      p_notes: '',
      ...(override
        ? {
            p_override: true,
            p_override_reason: override.reason
          }
        : {})
    })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const record = readRecordOrNull(data);

  if (!response.ok || !record) {
    throw new Error(getErrorMessage(data) || 'Falha ao vincular o parceiro a esta venda.');
  }

  return {
    success: record.success !== false,
    linked: record.linked === true,
    alreadyLinked: record.already_linked === true,
    reason: typeof record.reason === 'string' ? record.reason : null,
    partnerId: record.partner_id != null ? String(record.partner_id) : null,
    partnerName: pickString(record, ['partner_name']) || null,
    profileType: record.profile_type ? normalizeProfileType(record.profile_type) : null,
    saleOrderId: String(record.sale_order_id ?? saleOrderId),
    attributionId: record.attribution_id != null ? String(record.attribution_id) : null,
    saleAmount: record.sale_amount != null ? pickNumber(record, ['sale_amount']) : null,
    soldAt: typeof record.sold_at === 'string' ? record.sold_at : null,
    firstSaleOrderId: record.first_sale_order_id != null ? String(record.first_sale_order_id) : null,
    attributionType: typeof record.attribution_type === 'string' ? record.attribution_type : null,
  };
};

const mapClientSaleOrderSummary = (record: Record<string, unknown>): ClientSaleOrderSummary | null => {
  if (record.sale_order_id == null) return null;

  const products = Array.isArray(record.products)
    ? (record.products as unknown[])
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map(mapAthleteAcquisitionSaleProduct)
    : [];

  return {
    saleOrderId: String(record.sale_order_id),
    clientId: String(record.client_id ?? ''),
    clientName: pickString(record, ['client_name']),
    clientPhone: pickString(record, ['client_phone']),
    soldAt: typeof record.sold_at === 'string' ? record.sold_at : null,
    createdAt: typeof record.created_at === 'string' ? record.created_at : null,
    amount: pickNumber(record, ['amount']),
    isPaid: record.is_paid === true,
    alreadyLinked: record.already_linked === true,
    productsCount: pickNumber(record, ['products_count']) || products.length,
    orderStatus: pickString(record, ['order_status']),
    products,
  };
};

export const getClientSaleOrders = async (clientPhone: string): Promise<ClientSaleOrderSummary[]> => {
  const response = await requestWithAthletesMiddleware({
    endpoint: GET_CLIENT_SALE_ORDERS_ENDPOINT,
    body: JSON.stringify({ p_client_phone: clientPhone })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['orders', 'sale_orders']);

  if (!response.ok || !records) {
    throw new Error(getErrorMessage(data) || 'Falha ao buscar os pedidos deste cliente.');
  }

  return records
    .map(mapClientSaleOrderSummary)
    .filter((order): order is ClientSaleOrderSummary => order !== null)
    .sort((left, right) => {
      const leftDate = left.soldAt ?? left.createdAt ?? '';
      const rightDate = right.soldAt ?? right.createdAt ?? '';
      return rightDate.localeCompare(leftDate);
    });
};
