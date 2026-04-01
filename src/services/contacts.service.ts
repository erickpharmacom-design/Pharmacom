import { sellers, suppliersMini } from '@/mocks/contacts';
import { Client, ClientDetails, Seller, Supplier } from '@/types/domain';

interface ClientsApiRecord {
  id: number;
  contact_type_id: number;
  contact_type_name: string;
  seller_id: number;
  seller_name: string;
  full_name: string;
  cpf: string;
  birth_date: string;
  email: string;
  phone: string;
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

const CLIENTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/clients/get_clients';
const CEP_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/clients/get-address-by-cep';
const CLIENTS_CLIENT_ID = 'b61ec48c-9577-44c2-ac0a-a7f008384769';
const ACCESS_KEY = 'pharmacom_access_token';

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

const mapClientStatus = (isActive: boolean): Client['status'] =>
  isActive ? 'ativo' : 'inativo';

const normalizeText = (value: string | null | undefined) => value ?? '';

const getAccessToken = () => {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(ACCESS_KEY) || '';
};

const getPagination = (records: ClientsApiRecord[], requestedPage: number) => {
  const firstRecord = records[0];

  return {
    currentPage: firstRecord?.current_page ?? requestedPage,
    perPage: firstRecord?.per_page ?? records.length,
    totalPages: firstRecord?.total_pages ?? (records.length ? 1 : 0),
    totalCount: firstRecord?.total_count ?? records.length
  };
};

const mapClientSummary = (record: ClientsApiRecord): Client => ({
  id: String(record.id),
  name: record.full_name,
  phone: record.phone,
  city: [normalizeText(record.main_city), normalizeText(record.main_state)]
    .filter(Boolean)
    .join('/'),
  sellerId: String(record.seller_id),
  sellerName: record.seller_name,
  status: mapClientStatus(record.is_active)
});

const mapClientDetails = (record: ClientsApiRecord): ClientDetails => ({
  id: String(record.id),
  contactTypeId: record.contact_type_id,
  contactTypeName: record.contact_type_name,
  sellerId: String(record.seller_id),
  sellerName: record.seller_name,
  fullName: record.full_name,
  cpf: record.cpf,
  birthDate: record.birth_date,
  email: record.email,
  phone: record.phone,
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

const requestClients = async ({
  id,
  page = 1
}: {
  id?: number;
  page?: number;
}) => {
  const accessToken = getAccessToken();

  if (!accessToken) {
    throw new Error('Sessao expirada. Faca login novamente.');
  }

  const response = await fetch(CLIENTS_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: CLIENTS_CLIENT_ID,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(id == null ? { page } : { id, page })
  });

  const data = (await response.json().catch(() => null)) as
    | ClientsApiResponse
    | ClientsApiRecord[]
    | null;
  const responseBody = Array.isArray(data) ? data : data?.body;

  if (!response.ok || !Array.isArray(responseBody)) {
    const errorMessage =
      !Array.isArray(responseBody) && responseBody
        ? responseBody.message
        : undefined;
    throw new Error(errorMessage || 'Falha ao listar clientes.');
  }

  return responseBody;
};

export const getClients = async ({
  id,
  page = 1
}: {
  id?: number;
  page?: number;
} = {}): Promise<ClientListResult> => {
  const records = await requestClients({ id, page });

  return {
    items: records.map(mapClientSummary),
    ...getPagination(records, page)
  };
};

export const getClientDetails = async (
  id: number,
  page = 1
): Promise<ClientDetailsResult> => {
  const records = await requestClients({ id, page });
  const clientRecord = records[0];

  if (!clientRecord) {
    throw new Error('Cliente nao encontrado.');
  }

  return {
    client: mapClientDetails(clientRecord),
    ...getPagination(records, page)
  };
};

export const getAddressByCep = async (cep: string): Promise<CepAddressResult> => {
  const accessToken = getAccessToken();

  if (!accessToken) {
    throw new Error('Sessao expirada. Faca login novamente.');
  }

  const response = await fetch(CEP_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: CLIENTS_CLIENT_ID,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ cep })
  });

  const data = (await response.json().catch(() => null)) as CepApiResponse | null;

  if (!response.ok || !data?.success || !data.return) {
    throw new Error(data?.message || 'Falha ao buscar CEP.');
  }

  return {
    zipCode: normalizeText(data.return.cep),
    street: normalizeText(data.return.logradouro),
    complement: normalizeText(data.return.complemento),
    neighborhood: normalizeText(data.return.bairro),
    city: normalizeText(data.return.localidade),
    state: normalizeText(data.return.uf)
  };
};

export const getSellers = async (): Promise<Seller[]> => sellers;
export const getSuppliersMini = async (): Promise<Supplier[]> => suppliersMini;
