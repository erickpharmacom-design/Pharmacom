import { backendClientId, websiteBackendHost, getAccessToken, getCurrentUserId, getErrorMessage } from '@/lib/api';

export interface MetaProduct {
  product_id: number;
  title: string;
  description: string;
  price: string;
  image_link: string;
  brand: string;
  stock: number;
}

export interface CatalogClient {
  client_id: number;
  full_name: string;
  phone: string;
  city?: string;
  state?: string;
  full_address?: string;
}

const CATALOG_ID = '955507900848313';

const buildUrl = (path: string) => `${websiteBackendHost}${path}`;

const request = async (endpoint: string, body: Record<string, unknown> = {}): Promise<Response> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) {
    throw new Error('Configuração do serviço indisponível.');
  }
  if (!accessToken) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
};

export const getMetaProducts = async (search?: string): Promise<MetaProduct[]> => {
  const body: Record<string, unknown> = {};
  if (search?.trim()) body.search = search.trim();

  const response = await request(buildUrl('/catalog/get-meta-products'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  const list = Array.isArray(data) ? data : null;

  if (!response.ok || !list) {
    throw new Error(getErrorMessage(data) || 'Falha ao buscar produtos do catálogo.');
  }

  return list as MetaProduct[];
};

export const getAllClients = async (search?: string): Promise<CatalogClient[]> => {
  const body: Record<string, unknown> = {};
  if (search?.trim()) body.search = search.trim();

  const response = await request(buildUrl('/clients/get-all-clients'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  const list = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).body)
      ? (data as Record<string, unknown>).body
      : null;

  if (!response.ok || !list) {
    throw new Error(getErrorMessage(data) || 'Falha ao buscar clientes.');
  }

  return list as CatalogClient[];
};

export interface CatalogDiscount {
  type: 'percentage' | 'fixed';
  value: number;
}

export const sendCatalogToClient = async (
  productIds: number[],
  phone: string,
  includeInsurance: boolean,
  discount?: CatalogDiscount
): Promise<void> => {
  const body: Record<string, unknown> = {
    catalog_id: CATALOG_ID,
    products: productIds.map((id) => ({ id: String(id) })),
    phone,
    include_insurance: includeInsurance,
    include_discount: !!discount,
  };
  const userId = getCurrentUserId();
  if (userId) {
    body.user_id = userId;
  }
  if (discount) {
    body.discount_type = discount.type;
    body.discount_value = discount.value;
  }
  const response = await request(buildUrl('/catalog/send_client_product'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao enviar catálogo ao cliente.');
  }
};

export interface ManualCatalogProduct {
  id: number;
  quantity: number;
}

export interface ManualSaleOptions {
  clientId?: number;
  includeInsurance: boolean;
  insuranceBaseValue?: number;
  insuranceValue?: number;
  discount?: CatalogDiscount;
  sendProductsToClient: boolean;
}

interface InPersonManualSaleOptions extends Omit<ManualSaleOptions, 'sendProductsToClient'> {
  clientId: number;
  idempotencyKey: string;
}

export const buildManualSalePayload = (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleOptions
): Record<string, unknown> => {
  const body: Record<string, unknown> = {
    user_phone: phone.replace(/\D/g, ''),
    catalog_id: CATALOG_ID,
    include_insurance: options.includeInsurance,
    include_discount: !!options.discount,
    send_products_to_client: options.sendProductsToClient,
    products: products.map((product) => ({
      id: String(product.id),
      quantity: product.quantity,
    })),
  };

  if (options.clientId && options.clientId > 0) {
    body.client_id = options.clientId;
  }

  const userId = getCurrentUserId();
  if (userId) {
    body.user_id = userId;
  }

  if (options.discount) {
    body.discount_type = options.discount.type;
    body.discount_value = options.discount.value;
  }

  if (options.includeInsurance && options.insuranceBaseValue != null && options.insuranceValue != null) {
    body.insurance_base_value = options.insuranceBaseValue;
    body.insurance_value = options.insuranceValue;
    body.insurance_rate = 15;
  }

  return body;
};

export const sendManualCatalog = async (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleOptions
): Promise<void> => {
  const body = buildManualSalePayload(products, phone, options);
  const response = await request(buildUrl('/catalog/send_produtc_manual'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao enviar catálogo manual.');
  }
};

export const registerInPersonManualSale = async (
  products: ManualCatalogProduct[],
  phone: string,
  options: InPersonManualSaleOptions
): Promise<void> => {
  const userId = getCurrentUserId();
  if (!Number.isInteger(options.clientId) || options.clientId <= 0) {
    throw new Error('Cliente inválido para registrar a venda presencial.');
  }
  if (!userId) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (!options.idempotencyKey.trim()) {
    throw new Error('Não foi possível preparar a venda presencial. Tente novamente.');
  }

  const payload = {
    header_client_id: options.clientId,
    client_id: options.clientId,
    user_id: userId,
    user_phone: phone.replace(/\D/g, ''),
    catalog_id: CATALOG_ID,
    products: products.map((product) => ({
      id: product.id,
      quantity: product.quantity,
    })),
    include_insurance: options.includeInsurance,
    insurance_base_value: options.includeInsurance ? options.insuranceBaseValue ?? 0 : 0,
    insurance_value: options.includeInsurance ? options.insuranceValue ?? 0 : 0,
    insurance_rate: 15,
    include_discount: !!options.discount,
    discount_type: options.discount?.type ?? 'fixed',
    discount_value: options.discount?.value ?? 0,
    idempotency_key: options.idempotencyKey,
  };

  const response = await request(buildUrl('/orders/register_manual_sale'), { payload });
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao registrar a venda presencial.');
  }
};
