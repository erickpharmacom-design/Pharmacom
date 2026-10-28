import { Client, ClientDetails, Seller, Supplier } from '@/types/domain';
import { findClientRecordById } from '@/utils/clientSelection';
import { normalizeOptionalDate, sanitizeDateLikeFields } from '@/utils/payloadGuards';
import { backendClientId, websiteBackendHost, getAccessToken, getErrorMessage, fetchWithAuth } from '@/lib/api';

interface ClientsApiRecord {
  id: number;
  contact_type_id: number;
  contact_type_name: string;
  seller_id: number | null;
  seller_name: string | null;
  full_name: string | null;
  cpf: string | null;
  birth_date: string | null;
  email: string | null;
  phone: string | null;
  contact_source: string | null;
  notes: string | null;
  main_street: string | null;
  main_number: string | null;
  main_neighborhood: string | null;
  main_city: string | null;
  main_state: string | null;
  main_zip_code: string | null;
  main_complement: string | null;
  delivery_street: string | null;
  delivery_number: string | null;
  delivery_neighborhood: string | null;
  delivery_city: string | null;
  delivery_state: string | null;
  delivery_zip_code: string | null;
  delivery_complement: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  total_count: number;
  current_page: number;
  per_page: number;
  total_pages: number;
}

interface ClientsApiErrorBody {
  message?: string;
  success?: boolean;
}

interface ClientsApiResponse {
  headers?: Record<string, string>;
  body?: ClientsApiRecord[] | ClientsApiErrorBody;
}

interface SuppliersApiRecord {
  id?: string | number;
  supplier_id?: string | number;
  contact_type_id?: number;
  company_name?: string | null;
  trade_name?: string | null;
  document?: string | null;
  email?: string | null;
  full_name?: string | null;
  name?: string | null;
  supplier_name?: string | null;
  contact_name?: string | null;
  contact?: string | null;
  contact_source?: string | null;
  notes?: string | null;
  phone?: string | null;
  telefone?: string | null;
  street?: string | null;
  number?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  cidade?: string | null;
  state?: string | null;
  uf?: string | null;
  zip_code?: string | null;
  complement?: string | null;
  is_active?: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

interface SellersApiRecord {
  id?: string | number;
  seller_id?: string | number;
  user_id?: string | null;
  name?: string | null;
  seller_name?: string | null;
  full_name?: string | null;
  phone?: string | null;
  is_active?: boolean | null;
  total_count?: number;
  total_pages?: number;
  per_page?: number;
  current_page?: number;
}

export interface ClientListResult {
  items: Client[];
  currentPage: number;
  perPage: number;
  totalPages: number;
  totalCount: number;
}

export interface ClientDetailsResult {
  client: ClientDetails;
  currentPage: number;
  perPage: number;
  totalPages: number;
  totalCount: number;
}

export interface CepAddressResult {
  zipCode: string;
  street: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
}

export interface CreateClientInput {
  contactTypeId: number;
  sellerId: number;
  fullName: string;
  cpf: string;
  birthDate: string | null;
  email: string;
  phone: string;
  contactSource: string;
  notes: string;
  mainStreet: string;
  mainNumber: string;
  mainNeighborhood: string;
  mainCity: string;
  mainState: string;
  mainZipCode: string;
  mainComplement: string;
  deliveryStreet: string;
  deliveryNumber: string;
  deliveryNeighborhood: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryZipCode: string;
  deliveryComplement: string;
  isActive: boolean;
}

export interface CreateSupplierInput {
  contactTypeId: number;
  companyName: string;
  tradeName: string;
  document: string;
  email: string;
  phone: string;
  contactName: string;
  contactSource: string;
  notes: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string;
  complement: string;
  isActive: boolean;
}

const buildWebsiteUrl = (path: string) => `${websiteBackendHost}${path}`;

const CLIENTS_ENDPOINT = buildWebsiteUrl('/clients/get_clients');
const CREATE_CLIENT_ENDPOINT = buildWebsiteUrl('/clients/create_client');
const CREATE_OR_UPDATE_CLIENT_ENDPOINT = buildWebsiteUrl('/clients/create_or_update_client');
const CREATE_SUPPLIER_ENDPOINT = buildWebsiteUrl('/suppliers/create_supplier');
const CREATE_OR_UPDATE_SUPPLIER_ENDPOINT = buildWebsiteUrl('/suppliers/create_or_update_supplier');
const DEACTIVATE_CLIENT_ENDPOINT = buildWebsiteUrl('/clients/deactivate_client');
const INACTIVATE_SUPPLIER_ENDPOINTS = [
  buildWebsiteUrl('/suppliers/deactivate_supplier')
];
const CEP_ENDPOINT = buildWebsiteUrl('/clients/get-address-by-cep');
const SUPPLIERS_ENDPOINT = buildWebsiteUrl('/suppliers/get_suppliers');
const SELLERS_ENDPOINT = buildWebsiteUrl('/sellers/get_sellers');
const CONTACTS_LIST_CACHE_TTL_MS = 30000;

let sellersCache: { value: Seller[]; expiresAt: number } | null = null;
let sellersInFlight: Promise<Seller[]> | null = null;
let suppliersCache: { value: Supplier[]; expiresAt: number } | null = null;
let suppliersInFlight: Promise<Supplier[]> | null = null;

const cloneSellers = (items: Seller[]) => items.map((item) => ({ ...item }));
const cloneSuppliers = (items: Supplier[]) => items.map((item) => ({ ...item }));

const clearSuppliersCache = () => {
  suppliersCache = null;
  suppliersInFlight = null;
};

interface CepApiResponse {
  success?: boolean;
  message?: string;
  return?: {
    cep?: string | null;
    logradouro?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    localidade?: string | null;
    uf?: string | null;
  };
}

interface CepPayloadAddress {
  cep?: string | null;
  logradouro?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  localidade?: string | null;
  uf?: string | null;
}

const normalizeText = (value: string | null | undefined) => value ?? '';
const normalizeUnknownText = (value: unknown) =>
  typeof value === 'string' ? value : value == null ? '' : String(value);

const getPagination = (
  records: ClientsApiRecord[],
  requestedPage: number
) => {
  const firstRecord = records[0];
  const perPage = Math.max(firstRecord?.per_page ?? records.length, 1);
  const totalCount = Math.max(firstRecord?.total_count ?? records.length, records.length);
  const totalPagesFromCount = totalCount > 0 ? Math.ceil(totalCount / Math.max(perPage, 1)) : 0;
  const totalPages = Math.max(firstRecord?.total_pages ?? 0, totalPagesFromCount);

  return {
    currentPage: Math.max(1, firstRecord?.current_page ?? requestedPage),
    perPage,
    totalPages,
    totalCount
  };
};

const mapClientSummary = (record: ClientsApiRecord): Client => ({
  id: String(record.id),
  name: normalizeText(record.full_name),
  cpf: normalizeText(record.cpf),
  phone: normalizeText(record.phone),
  city: [normalizeText(record.main_city), normalizeText(record.main_state)]
    .filter(Boolean)
    .join('/'),
  // Cliente sem vendedor vem com seller_id/seller_name nulos.
  sellerId: normalizeUnknownText(record.seller_id),
  sellerName: normalizeText(record.seller_name),
  isActive: record.is_active
});

const mapClientDetails = (record: ClientsApiRecord): ClientDetails => ({
  id: String(record.id),
  contactTypeId: record.contact_type_id,
  contactTypeName: record.contact_type_name,
  // Cliente sem vendedor vem com seller_id/seller_name nulos.
  sellerId: normalizeUnknownText(record.seller_id),
  sellerName: normalizeText(record.seller_name),
  fullName: normalizeText(record.full_name),
  cpf: normalizeText(record.cpf),
  birthDate: normalizeText(record.birth_date),
  email: normalizeText(record.email),
  phone: normalizeText(record.phone),
  contactSource: normalizeText(record.contact_source),
  notes: normalizeText(record.notes),
  mainStreet: normalizeText(record.main_street),
  mainNumber: normalizeText(record.main_number),
  mainNeighborhood: normalizeText(record.main_neighborhood),
  mainCity: normalizeText(record.main_city),
  mainState: normalizeText(record.main_state),
  mainZipCode: normalizeText(record.main_zip_code),
  mainComplement: normalizeText(record.main_complement),
  deliveryStreet: normalizeText(record.delivery_street),
  deliveryNumber: normalizeText(record.delivery_number),
  deliveryNeighborhood: normalizeText(record.delivery_neighborhood),
  deliveryCity: normalizeText(record.delivery_city),
  deliveryState: normalizeText(record.delivery_state),
  deliveryZipCode: normalizeText(record.delivery_zip_code),
  deliveryComplement: normalizeText(record.delivery_complement),
  isActive: record.is_active,
  createdAt: record.created_at,
  updatedAt: record.updated_at
});

const parseCepAddress = (data: unknown): CepPayloadAddress | null => {
  if (!data || typeof data !== 'object') return null;
  const source = data as Record<string, unknown>;

  const directReturn =
    source.return && typeof source.return === 'object'
      ? (source.return as Record<string, unknown>)
      : null;
  if (directReturn) {
    return {
      cep: typeof directReturn.cep === 'string' ? directReturn.cep : null,
      logradouro:
        typeof directReturn.logradouro === 'string' ? directReturn.logradouro : null,
      complemento:
        typeof directReturn.complemento === 'string' ? directReturn.complemento : null,
      bairro: typeof directReturn.bairro === 'string' ? directReturn.bairro : null,
      localidade:
        typeof directReturn.localidade === 'string' ? directReturn.localidade : null,
      uf: typeof directReturn.uf === 'string' ? directReturn.uf : null
    };
  }

  if (source.body && typeof source.body === 'object') {
    const bodyAddress = parseCepAddress({ return: source.body });
    if (bodyAddress) return bodyAddress;
  }

  if (Array.isArray(source.payload) && source.payload[0] && typeof source.payload[0] === 'object') {
    const payloadAddress = parseCepAddress({ return: source.payload[0] });
    if (payloadAddress) return payloadAddress;
  }

  return null;
};

const requestWithContactsMiddleware = async ({
  endpoint,
  body,
  includeJsonContentType = true
}: {
  endpoint: string;
  body: BodyInit;
  includeJsonContentType?: boolean;
}) => {
  const accessToken = getAccessToken();

  if (!websiteBackendHost || !backendClientId) {
    throw new Error('Configuração do serviço indisponível. Tente novamente em instantes.');
  }

  if (!accessToken) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }

  // fetchWithAuth renova a sessão num 401 e repete a chamada.
  return fetchWithAuth(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      ...(includeJsonContentType ? { 'Content-Type': 'application/json' } : {})
    },
    body
  });
};

const requestClients = async ({
  id,
  page = 1,
  perPage
}: {
  id?: number;
  page?: number;
  perPage?: number;
}) => {
  const body: Record<string, unknown> = {};
  if (id != null) body.client_id = id;
  if (page > 1) body.page = page;
  if (perPage != null) body.per_page = perPage;

  const response = await requestWithContactsMiddleware({
    endpoint: CLIENTS_ENDPOINT,
    body: JSON.stringify(body)
  });

  const data = (await response.json().catch(() => null)) as
    | ClientsApiResponse
    | ClientsApiRecord[]
    | null;
  const responseBody = Array.isArray(data) ? data : data?.body;

  if (!response.ok || !Array.isArray(responseBody)) {
    const errorMessage = !Array.isArray(responseBody)
      ? getErrorMessage(responseBody)
      : undefined;
    throw new Error(errorMessage || 'Falha ao listar clientes.');
  }

  return responseBody;
};

export const getClients = async ({
  id,
  page = 1,
  perPage,
  includeInactive = false
}: {
  id?: number;
  page?: number;
  perPage?: number;
  includeInactive?: boolean;
} = {}): Promise<ClientListResult> => {
  const records = await requestClients({ id, page, perPage });
  const visibleRecords = includeInactive
    ? records
    : records.filter((record) => record.is_active !== false);

  return {
    items: visibleRecords.map(mapClientSummary),
    ...getPagination(records, page)
  };
};

export const getClientDetails = async (
  id: number,
  page = 1,
  perPage?: number
): Promise<ClientDetailsResult> => {
  const firstPage = Math.max(1, page);
  const maxLookupPage = firstPage + 49;
  let currentPage = firstPage;
  let totalPages = firstPage;
  const seenPages = new Set<string>();

  while (currentPage <= totalPages && currentPage <= maxLookupPage) {
    const records = await requestClients({ id, page: currentPage, perPage });
    const pagination = getPagination(records, currentPage);
    const clientRecord = findClientRecordById(records, id);

    if (clientRecord) {
      return {
        client: mapClientDetails(clientRecord),
        ...pagination
      };
    }

    if (records.length === 0) break;

    const pageSignature = records.map((record) => String(record.id)).join(',');
    if (seenPages.has(pageSignature)) break;
    seenPages.add(pageSignature);

    totalPages = Math.max(currentPage, pagination.totalPages);
    currentPage += 1;
  }

  throw new Error('Não foi possível carregar os dados do cliente selecionado.');
};

export const getAddressByCep = async (cep: string): Promise<CepAddressResult> => {
  const normalizedCep = cep.replace(/\D/g, '').slice(0, 8);
  if (normalizedCep.length !== 8) {
    throw new Error('CEP inválido. Informe 8 dígitos.');
  }

  const requestBodies = [
    JSON.stringify({ cep: normalizedCep }),
    JSON.stringify({ zip_code: normalizedCep }),
    JSON.stringify({ cep: normalizedCep, zip_code: normalizedCep })
  ];

  let lastErrorMessage: string | undefined;
  for (const body of requestBodies) {
    const response = await requestWithContactsMiddleware({
      endpoint: CEP_ENDPOINT,
      body
    });

    const data = (await response.json().catch(() => null)) as CepApiResponse | null;
    const parsedAddress = parseCepAddress(data);
    const isSuccess = data?.success !== false;

    if (response.ok && isSuccess && parsedAddress) {
      return {
        zipCode: normalizeText(parsedAddress.cep),
        street: normalizeText(parsedAddress.logradouro),
        complement: normalizeText(parsedAddress.complemento),
        neighborhood: normalizeText(parsedAddress.bairro),
        city: normalizeText(parsedAddress.localidade),
        state: normalizeText(parsedAddress.uf)
      };
    }

    lastErrorMessage = getErrorMessage(data) || lastErrorMessage;
    if (response.status !== 400 && response.status !== 422) {
      break;
    }
  }

  throw new Error(lastErrorMessage || 'Falha ao buscar CEP.');
};

const stripDigits = (value: string) => value.replace(/\D/g, '');

export const findClientByDocument = async (cpf: string): Promise<Client | null> => {
  const normalizedCpf = stripDigits(cpf).slice(0, 11);
  if (!normalizedCpf) return null;

  const PAGE_SIZE = 100;
  const MAX_PAGES = 50;
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages && page <= MAX_PAGES) {
    const result = await getClients({
      page,
      perPage: PAGE_SIZE,
      includeInactive: true
    });

    const found = result.items.find(
      (client) => stripDigits(client.cpf || '').slice(0, 11) === normalizedCpf
    );
    if (found) return found;

    if (result.items.length === 0) break;
    totalPages = result.totalPages > 0 ? result.totalPages : totalPages;
    page += 1;
  }

  return null;
};

const buildClientPayload = (input: CreateClientInput) => ({
  contact_type_id: input.contactTypeId,
  seller_id: input.sellerId,
  full_name: input.fullName,
  cpf: stripDigits(input.cpf).slice(0, 11),
  birth_date: normalizeOptionalDate(input.birthDate),
  email: input.email,
  phone: stripDigits(input.phone),
  contact_source: input.contactSource,
  notes: input.notes,
  main_street: input.mainStreet,
  main_number: input.mainNumber,
  main_neighborhood: input.mainNeighborhood,
  main_city: input.mainCity,
  main_state: input.mainState,
  main_zip_code: stripDigits(input.mainZipCode).slice(0, 8),
  main_complement: input.mainComplement,
  delivery_street: input.deliveryStreet,
  delivery_number: input.deliveryNumber,
  delivery_neighborhood: input.deliveryNeighborhood,
  delivery_city: input.deliveryCity,
  delivery_state: input.deliveryState,
  delivery_zip_code: stripDigits(input.deliveryZipCode).slice(0, 8),
  delivery_complement: input.deliveryComplement
});

const buildSupplierPayload = (input: CreateSupplierInput) => ({
  contact_type_id: input.contactTypeId,
  company_name: input.companyName,
  trade_name: input.tradeName,
  document: stripDigits(input.document),
  email: input.email,
  phone: stripDigits(input.phone),
  contact_name: input.contactName,
  contact_source: input.contactSource,
  notes: input.notes,
  street: input.street,
  number: input.number,
  neighborhood: input.neighborhood,
  city: input.city,
  state: input.state,
  zip_code: stripDigits(input.zipCode).slice(0, 8),
  complement: input.complement
});

const pickFirstAvailableEndpoint = async ({
  endpoints,
  body
}: {
  endpoints: string[];
  body: BodyInit;
}) => {
  let lastResponse: Response | null = null;
  let lastError: Error | null = null;

  for (const endpoint of endpoints) {
    try {
      const response = await requestWithContactsMiddleware({
        endpoint,
        body
      });

      if (response.status === 404) {
        lastResponse = response;
        continue;
      }

      return response;
    } catch (error) {
      lastError =
        error instanceof Error ? error : new Error('Falha de rede ao chamar endpoint.');
      continue;
    }
  }

  if (lastError) {
    throw lastError;
  }

  return lastResponse;
};

export const createClient = async (input: CreateClientInput): Promise<void> => {
  const basePayload = buildClientPayload(input);
  const requestPayload = sanitizeDateLikeFields({
    ...basePayload,
    contact_type_id: String(basePayload.contact_type_id),
    seller_id: String(basePayload.seller_id),
    is_active: input.isActive
  });
  const response = await requestWithContactsMiddleware({
    endpoint: CREATE_CLIENT_ENDPOINT,
    body: JSON.stringify(requestPayload)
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
    throw new Error(payload?.message || data?.message || 'Falha ao criar cliente.');
  }
};

export const createOrUpdateClient = async (input: CreateClientInput): Promise<void> => {
  const basePayload = buildClientPayload(input);
  const requestPayload = sanitizeDateLikeFields({
    ...basePayload,
    contact_type_id: String(basePayload.contact_type_id),
    seller_id: String(basePayload.seller_id),
    is_active: true
  });
  const response = await requestWithContactsMiddleware({
    endpoint: CREATE_OR_UPDATE_CLIENT_ENDPOINT,
    body: JSON.stringify(requestPayload)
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
    throw new Error(payload?.message || data?.message || 'Falha ao atualizar cliente.');
  }
};

export const createSupplier = async (input: CreateSupplierInput): Promise<void> => {
  const requestBody = JSON.stringify(sanitizeDateLikeFields({
    ...buildSupplierPayload(input),
    is_active: input.isActive
  }));

  const response = await requestWithContactsMiddleware({
    endpoint: CREATE_SUPPLIER_ENDPOINT,
    body: requestBody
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
    throw new Error(payload?.message || data?.message || 'Falha ao criar fornecedor.');
  }

  clearSuppliersCache();
};

export const createOrUpdateSupplier = async (input: CreateSupplierInput): Promise<void> => {
  const basePayload = buildSupplierPayload(input);
  const requestPayload = sanitizeDateLikeFields({
    ...basePayload,
    contact_type_id: String(basePayload.contact_type_id),
    is_active: true
  });
  const response = await requestWithContactsMiddleware({
    endpoint: CREATE_OR_UPDATE_SUPPLIER_ENDPOINT,
    body: JSON.stringify(requestPayload)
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
    throw new Error(payload?.message || data?.message || 'Falha ao atualizar fornecedor.');
  }

  clearSuppliersCache();
};

export const inactivateClient = async (id: number): Promise<void> => {
  const response = await requestWithContactsMiddleware({
    endpoint: DEACTIVATE_CLIENT_ENDPOINT,
    body: JSON.stringify({
      client_id: id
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
    throw new Error(payload?.message || data?.message || 'Falha ao inativar cliente.');
  }
};

export const inactivateSupplier = async (id: string): Promise<void> => {
  const parsedId = Number(id);
  if (!Number.isFinite(parsedId)) {
    throw new Error('ID de fornecedor inválido.');
  }

  const response = await pickFirstAvailableEndpoint({
    endpoints: INACTIVATE_SUPPLIER_ENDPOINTS,
    body: JSON.stringify({
      supplier_id: parsedId
    }
    )
  });

  if (!response) {
    throw new Error('Endpoint de inativação de fornecedor não encontrado.');
  }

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
    throw new Error(payload?.message || data?.message || 'Falha ao inativar fornecedor.');
  }

  clearSuppliersCache();
};

const toSeller = (record: SellersApiRecord): Seller | null => {
  const id = normalizeUnknownText(record.id ?? record.seller_id).trim();
  const name = normalizeText(record.name ?? record.seller_name ?? record.full_name).trim();
  const userId = normalizeUnknownText(record.user_id);
  const phone = normalizeUnknownText(record.phone);
  const isActive = record.is_active ?? true;

  if (!id || !name) {
    return null;
  }

  return {
    id,
    name,
    userId: userId || undefined,
    phone: phone || undefined,
    isActive
  };
};

const extractSellersList = (data: unknown): SellersApiRecord[] | null => {
  if (Array.isArray(data)) return data as SellersApiRecord[];
  if (!data || typeof data !== 'object') return null;

  const source = data as Record<string, unknown>;
  const body = source.body;
  if (Array.isArray(body)) return body as SellersApiRecord[];

  const returned = source.return;
  if (Array.isArray(returned)) return returned as SellersApiRecord[];
  if (returned && typeof returned === 'object') {
    const returnedValue = returned as Record<string, unknown>;
    if (Array.isArray(returnedValue.sellers)) {
      return returnedValue.sellers as SellersApiRecord[];
    }
    if (Array.isArray(returnedValue.items)) {
      return returnedValue.items as SellersApiRecord[];
    }
  }

  const payload = source.payload;
  if (Array.isArray(payload)) return payload as SellersApiRecord[];
  if (payload && typeof payload === 'object') {
    const payloadValue = payload as Record<string, unknown>;
    if (Array.isArray(payloadValue.sellers)) {
      return payloadValue.sellers as SellersApiRecord[];
    }
    if (Array.isArray(payloadValue.items)) {
      return payloadValue.items as SellersApiRecord[];
    }
  }

  return null;
};

const extractSellersPagination = (records: SellersApiRecord[]) => {
  const first = records[0];
  if (!first) return null;

  const totalPagesRaw = Number(first.total_pages);
  const perPageRaw = Number(first.per_page);
  const totalCountRaw = Number(first.total_count);
  const currentPageRaw = Number(first.current_page);

  const totalPages = Number.isFinite(totalPagesRaw) && totalPagesRaw > 0 ? Math.trunc(totalPagesRaw) : null;
  const perPage = Number.isFinite(perPageRaw) && perPageRaw > 0 ? Math.trunc(perPageRaw) : null;
  const totalCount = Number.isFinite(totalCountRaw) && totalCountRaw >= 0 ? Math.trunc(totalCountRaw) : null;
  const currentPage = Number.isFinite(currentPageRaw) && currentPageRaw >= 0 ? Math.trunc(currentPageRaw) : null;

  if (totalPages == null && perPage == null && totalCount == null && currentPage == null) {
    return null;
  }

  return {
    totalPages,
    perPage,
    totalCount,
    currentPage
  };
};

export const getSellers = async ({
  force = false
}: {
  force?: boolean;
} = {}): Promise<Seller[]> => {
  if (!force) {
    const cached = sellersCache;
    if (cached && cached.expiresAt > Date.now()) {
      return cloneSellers(cached.value);
    }
  }

  if (sellersInFlight) {
    const ongoing = await sellersInFlight;
    return cloneSellers(ongoing);
  }

  const sellersPromise = (async () => {
    const PAGE_SIZE = 50;
    const MAX_PAGES = 100;
    const allSellers = new Map<string, Seller>();

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const response = await requestWithContactsMiddleware({
        endpoint: SELLERS_ENDPOINT,
        body: JSON.stringify({
          p_id: null,
          p_name: null,
          p_email: null,
          p_phone: null,
          p_is_active: null,
          p_limit: PAGE_SIZE,
          p_offset: page * PAGE_SIZE
        })
      });

      const data = (await response.json().catch(() => null)) as unknown;
      const sellersList = extractSellersList(data);

      if (!response.ok || !sellersList) {
        throw new Error(getErrorMessage(data) || 'Falha ao listar vendedores.');
      }

      if (sellersList.length === 0) {
        break;
      }

      const pagination = extractSellersPagination(sellersList);

      sellersList
        .filter((record) => record.is_active !== false)
        .map((record) => toSeller(record))
        .filter((seller): seller is Seller => seller != null)
        .forEach((seller) => {
          allSellers.set(seller.id, seller);
        });

      if (pagination?.totalPages != null) {
        const pageIndexFromApi =
          pagination.currentPage != null ? Math.max(0, pagination.currentPage - 1) : page;
        if (pageIndexFromApi >= pagination.totalPages - 1) {
          break;
        }
      }

      if (pagination?.totalCount != null && allSellers.size >= pagination.totalCount) {
        break;
      }

      if (sellersList.length < PAGE_SIZE) {
        break;
      }
    }

    const normalizedSellers = Array.from(allSellers.values());

    if (!normalizedSellers.length) {
      throw new Error('Nenhum vendedor disponível para seleção.');
    }

    sellersCache = {
      value: cloneSellers(normalizedSellers),
      expiresAt: Date.now() + CONTACTS_LIST_CACHE_TTL_MS
    };

    return normalizedSellers;
  })();

  sellersInFlight = sellersPromise;

  try {
    const result = await sellersPromise;
    return cloneSellers(result);
  } finally {
    sellersInFlight = null;
  }
};

const toSupplier = (record: SuppliersApiRecord, index: number): Supplier => {
  const companyName = normalizeText(record.company_name);
  const tradeName = normalizeText(record.trade_name);
  const contactName = normalizeText(record.contact_name ?? record.contact);
  const phone = normalizeText(record.phone ?? record.telefone);
  const city = normalizeText(record.city ?? record.cidade);
  const state = normalizeText(record.state ?? record.uf).toUpperCase();
  const name =
    tradeName ||
    companyName ||
    normalizeText(record.full_name ?? record.name ?? record.supplier_name) ||
    'Fornecedor';
  const id =
    normalizeUnknownText(record.id ?? record.supplier_id) || `sup-${index + 1}`;

  return {
    id,
    name,
    city,
    state,
    contact: contactName,
    phone,
    contactTypeId: record.contact_type_id,
    companyName,
    tradeName,
    document: normalizeText(record.document),
    email: normalizeText(record.email),
    contactName,
    contactSource: normalizeText(record.contact_source),
    notes: normalizeText(record.notes),
    street: normalizeText(record.street),
    number: normalizeText(record.number),
    neighborhood: normalizeText(record.neighborhood),
    zipCode: normalizeText(record.zip_code),
    complement: normalizeText(record.complement),
    isActive: record.is_active ?? true,
    createdAt: normalizeText(record.created_at),
    updatedAt: normalizeText(record.updated_at)
  };
};

const extractSuppliersList = (
  data: unknown
): SuppliersApiRecord[] | null => {
  if (Array.isArray(data)) return data as SuppliersApiRecord[];
  if (!data || typeof data !== 'object') return null;

  const source = data as Record<string, unknown>;
  const body = source.body;
  if (Array.isArray(body)) return body as SuppliersApiRecord[];

  const returned = source.return;
  if (Array.isArray(returned)) return returned as SuppliersApiRecord[];
  if (returned && typeof returned === 'object') {
    const returnedValue = returned as Record<string, unknown>;
    if (Array.isArray(returnedValue.suppliers)) {
      return returnedValue.suppliers as SuppliersApiRecord[];
    }
    if (Array.isArray(returnedValue.items)) {
      return returnedValue.items as SuppliersApiRecord[];
    }
  }

  const payload = source.payload;
  if (Array.isArray(payload)) return payload as SuppliersApiRecord[];

  return null;
};

export const getSuppliers = async ({
  force = false,
  includeInactive = false
}: {
  force?: boolean;
  includeInactive?: boolean;
} = {}): Promise<Supplier[]> => {
  if (includeInactive) {
    const response = await requestWithContactsMiddleware({
      endpoint: SUPPLIERS_ENDPOINT,
      body: '',
      includeJsonContentType: false
    });

    const data = (await response.json().catch(() => null)) as unknown;
    const suppliers = extractSuppliersList(data);

    if (!response.ok || !suppliers) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar fornecedores.');
    }

    return suppliers.map(toSupplier);
  }

  if (!force) {
    const cached = suppliersCache;
    if (cached && cached.expiresAt > Date.now()) {
      return cloneSuppliers(cached.value);
    }
  }

  if (suppliersInFlight) {
    const ongoing = await suppliersInFlight;
    return cloneSuppliers(ongoing);
  }

  const suppliersPromise = (async () => {
    const response = await requestWithContactsMiddleware({
      endpoint: SUPPLIERS_ENDPOINT,
      body: '',
      includeJsonContentType: false
    });

    const data = (await response.json().catch(() => null)) as unknown;
    const suppliers = extractSuppliersList(data);

    if (!response.ok || !suppliers) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar fornecedores.');
    }

    const normalizedSuppliers = suppliers
      .map(toSupplier)
      .filter((supplier) => supplier.isActive !== false);

    suppliersCache = {
      value: cloneSuppliers(normalizedSuppliers),
      expiresAt: Date.now() + CONTACTS_LIST_CACHE_TTL_MS
    };

    return normalizedSuppliers;
  })();

  suppliersInFlight = suppliersPromise;

  try {
    const result = await suppliersPromise;
    return cloneSuppliers(result);
  } finally {
    suppliersInFlight = null;
  }
};

export const findSupplierByDocument = async (
  document: string
): Promise<Supplier | null> => {
  const normalizedDocument = stripDigits(document);
  if (!normalizedDocument) return null;

  const suppliers = await getSuppliers({ force: true, includeInactive: true });
  return (
    suppliers.find(
      (supplier) => stripDigits(supplier.document || '') === normalizedDocument
    ) || null
  );
};


