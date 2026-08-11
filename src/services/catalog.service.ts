import { backendClientId, websiteBackendHost, getAccessToken, getCurrentUserId, getCurrentUserName, getErrorMessage } from '@/lib/api';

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
  title?: string;
  price?: string;
  quantity: number;
}

export interface ManualSaleOptions {
  clientId?: number;
  includeInsurance: boolean;
  insuranceBaseValue?: number;
  insuranceValue?: number;
  discount?: CatalogDiscount;
  sendProductsToClient: boolean;
  sellerId?: string;
  sellerUserId?: string;
  sellerName?: string;
  sellerPhone?: string;
}

interface InPersonManualSaleOptions extends Omit<ManualSaleOptions, 'sendProductsToClient'> {
  clientId: number;
  idempotencyKey: string;
  clientName: string;
  includeDelivery: boolean;
  deliveryType?: 'melhor_envio';
  deliveryAddress?: ManualSaleAddress;
  saleOrderId?: number;
  paymentId?: number;
}

type ManualSaleFreightOptions = Omit<InPersonManualSaleOptions, 'clientId'> & {
  clientId?: number;
};

export interface ManualSaleAddress {
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
}

const parsePrice = (value: string): number => {
  const parsed = Number.parseFloat(value.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeSellerId = (sellerId: string | number | undefined): number | string | undefined => {
  if (sellerId == null) return undefined;
  const parsed = Number(sellerId);
  return Number.isFinite(parsed) ? parsed : String(sellerId);
};

export const buildManualSalePayload = (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleOptions
): Record<string, unknown> => {
  const sellerPhone = options.sellerPhone?.replace(/\D/g, '') || '';
  const currentUserId = getCurrentUserId();
  const includeDeliveryFlag = Boolean((options as any).includeDelivery);
  const canIncludeInsurance = options.includeInsurance && (
    includeDeliveryFlag || options.sendProductsToClient
  );
  if (options.includeInsurance && !canIncludeInsurance) {
    throw new Error('Seguro só pode ser selecionado quando o envio Melhor Envio estiver ativo.');
  }
  const body: Record<string, unknown> = {
    user_phone: sellerPhone || phone.replace(/\D/g, ''),
    catalog_id: CATALOG_ID,
    include_insurance: canIncludeInsurance,
    include_discount: !!options.discount,
    products: products.map((product) => ({
      id: String(product.id),
      quantity: product.quantity,
    })),
  };

  if (options.clientId && options.clientId > 0) {
    body.client_id = options.clientId;
  }

  if (options.sellerId) {
    const sellerId = normalizeSellerId(options.sellerId);
    if (sellerId !== undefined) body.seller_id = sellerId;
  }

  const userId = options.sellerUserId || currentUserId;
  if (userId) {
    body.user_id = userId;
  }

  if (!options.sendProductsToClient) {
    body.send_products_to_client = false;
  }

  if (options.sellerName) {
    body.seller_name = options.sellerName;
  }

  if (options.discount) {
    body.discount_type = options.discount.type;
    body.discount_value = options.discount.value;
  }

  if (includeDeliveryFlag && options.includeInsurance && options.insuranceBaseValue != null && options.insuranceValue != null) {
    body.insurance_base_value = options.insuranceBaseValue;
    body.insurance_value = options.insuranceValue;
    body.insurance_rate = 15;
  }

  return body;
};

export const registerManualSaleWithFreight = async (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleFreightOptions
): Promise<void> => {
  if (!options.sellerId || !options.sellerUserId || !options.sellerPhone) {
    throw new Error('Vendedor responsável inválido para registrar a venda com frete.');
  }
  if (options.includeInsurance && !options.includeDelivery) {
    throw new Error('Seguro só pode ser selecionado quando o envio Melhor Envio estiver ativo.');
  }

  const cleanPhone = phone.replace(/\D/g, '');
  const items = products.map((product) => {
    const itemPrice = parsePrice(product.price ?? '0');
    return {
      name: product.title ?? '',
      title: product.title ?? '',
      currency: 'BRL',
      quantity: product.quantity,
      itemPrice,
      totalPrice: itemPrice * product.quantity,
      productRetailerId: String(product.id),
    };
  });

  const subtotal = items.reduce((sum, item) => sum + Number(item.totalPrice), 0);

  const body: Record<string, unknown> = {
    phone: cleanPhone,
    client_name: options.clientName,
    user_phone: options.sellerPhone?.replace(/\D/g, '') || '',
    user_id: options.sellerUserId,
    seller_id: normalizeSellerId(options.sellerId),
    seller_name: options.sellerName,
    catalog_id: CATALOG_ID,
    include_delivery: options.includeDelivery,
    delivery_type: options.deliveryType ?? null,
    has_address: Boolean(options.deliveryAddress),
    address: {
      zip_code: options.deliveryAddress?.zipCode ?? '',
      street: options.deliveryAddress?.street ?? '',
      number: options.deliveryAddress?.number ?? '',
      complement: options.deliveryAddress?.complement ?? '',
      neighborhood: options.deliveryAddress?.neighborhood ?? '',
      city: options.deliveryAddress?.city ?? '',
      state: options.deliveryAddress?.state ?? '',
    },
    include_insurance: options.includeInsurance,
    insurance_base_value: options.includeInsurance ? options.insuranceBaseValue ?? 0 : 0,
    insurance_rate: options.includeInsurance ? 15 : 0,
    insurance_value: options.includeInsurance ? options.insuranceValue ?? 0 : 0,
    include_discount: !!options.discount,
    discount_type: options.discount?.type ?? null,
    discount_value: options.discount?.value ?? 0,
    products: products.map((product) => ({
      id: String(product.id),
      quantity: product.quantity,
    })),
    order: {
      items: items.map((item) => ({
        name: item.name,
        title: item.title,
        currency: item.currency,
        quantity: item.quantity,
        itemPrice: item.itemPrice,
        totalPrice: item.totalPrice,
        productRetailerId: item.productRetailerId,
      })),
      total: { BRL: subtotal },
      subtotal: { BRL: subtotal },
    },
    send_products_to_client: false,
  };

  if (options.saleOrderId != null) {
    body.sale_order_id = options.saleOrderId;
  }
  if (options.paymentId != null) {
    body.payment_id = options.paymentId;
  }

  
  // Only include insurance details when insurance was selected
  if (options.includeInsurance) {
    body.insurance_base_value = options.insuranceBaseValue ?? 0;
    body.insurance_rate = 15;
    body.insurance_value = options.insuranceValue ?? 0;
  }
const response = await request(buildUrl('/orders/vendamanual_frete'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao registrar venda com frete.');
  }
};

export const registerManualSale = async (
  products: ManualCatalogProduct[],
  phone: string,
  options: InPersonManualSaleOptions
): Promise<void> => {
  if (!options.sellerId || !options.sellerUserId || !options.sellerPhone) {
    throw new Error('Vendedor responsável inválido para registrar a venda manual.');
  }

  if (options.includeInsurance && !options.includeDelivery) {
    throw new Error('Seguro só pode ser selecionado quando o envio Melhor Envio estiver ativo.');
  }

  const payload = buildManualSalePayload(products, phone, {
    ...options,
    sendProductsToClient: false,
  });
  if (options.idempotencyKey) {
    payload.idempotency_key = options.idempotencyKey;
  }

  if (options.clientId != null) {
    // API expects header_client_id along with client_id
    payload.header_client_id = options.clientId;
    payload.client_id = options.clientId;
  }

  // When using the 'register_manual_sale' endpoint the client expects the data
  // nested under a `payload` key.
  const response = await request(buildUrl('/orders/register_manual_sale'), { payload });
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao registrar venda manual.');
  }
};

export const sendManualCatalog = async (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleOptions
): Promise<void> => {
  const body = buildManualSalePayload(products, phone, options);
  const response = await request(buildUrl('/catalog/send_manual_catalog'), body);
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
  if (!Number.isInteger(options.clientId) || options.clientId <= 0) {
    throw new Error('Cliente inválido para registrar a venda presencial.');
  }
  if (!options.idempotencyKey.trim()) {
    throw new Error('Não foi possível preparar a venda presencial. Tente novamente.');
  }
  if (!options.sellerId || !options.sellerUserId || !options.sellerPhone) {
    throw new Error('Vendedor responsável inválido para registrar a venda presencial.');
  }

  if (options.includeInsurance && !options.includeDelivery) {
    throw new Error('Seguro só pode ser selecionado quando o envio Melhor Envio estiver ativo.');
  }

  const cleanPhone = phone.replace(/\D/g, '');
  const items = products.map((product) => ({
    name: product.title || '',
    title: product.title || '',
    currency: 'BRL',
    quantity: product.quantity,
    itemPrice: parsePrice(product.price ?? '0'),
    totalPrice: parsePrice(product.price ?? '0') * product.quantity,
    productRetailerId: String(product.id),
  }));

  const subtotal = items.reduce((sum, item) => sum + Number(item.totalPrice), 0);

  const body: Record<string, unknown> = {
    phone: cleanPhone,
    client_name: options.clientName,
    user_phone: options.sellerPhone?.replace(/\D/g, '') || '',
    user_id: options.sellerUserId,
    seller_id: normalizeSellerId(options.sellerId),
    seller_name: options.sellerName,
    catalog_id: CATALOG_ID,
    include_delivery: options.includeDelivery,
    has_address: Boolean(options.deliveryAddress),
    include_insurance: options.includeInsurance,
    insurance_base_value: options.includeInsurance ? options.insuranceBaseValue ?? 0 : 0,
    insurance_rate: options.includeInsurance ? 15 : 0,
    insurance_value: options.includeInsurance ? options.insuranceValue ?? 0 : 0,
    include_discount: !!options.discount,
    discount_type: options.discount?.type ?? 'fixed',
    discount_value: options.discount?.value ?? 0,
    products: products.map((product) => ({
      id: String(product.id),
      quantity: product.quantity,
    })),
    order: {
      items,
      total: { BRL: subtotal },
      subtotal: { BRL: subtotal },
    },
  };

  if (options.includeDelivery && options.deliveryType) {
    body.delivery_type = options.deliveryType;
  }

  if (options.deliveryAddress) {
    body.address = {
      zip_code: options.deliveryAddress.zipCode,
      street: options.deliveryAddress.street,
      number: options.deliveryAddress.number,
      complement: options.deliveryAddress.complement,
      neighborhood: options.deliveryAddress.neighborhood,
      city: options.deliveryAddress.city,
      state: options.deliveryAddress.state,
    };
  }

  if (options.saleOrderId != null) {
    body.sale_order_id = options.saleOrderId;
  }
  if (options.paymentId != null) {
    body.payment_id = options.paymentId;
  }

  
  // Only include insurance details when insurance was selected
  if (options.includeInsurance) {
    body.insurance_base_value = options.insuranceBaseValue ?? 0;
    body.insurance_rate = 15;
    body.insurance_value = options.insuranceValue ?? 0;
  }
const response = await request(buildUrl('/orders/vendamanual_frete'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao registrar a venda presencial.');
  }
};
