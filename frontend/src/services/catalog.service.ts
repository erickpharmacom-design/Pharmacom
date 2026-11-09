import {
  backendClientId,
  websiteBackendHost,
  getAccessToken,
  getCurrentUserId,
  getCurrentUserName,
  getErrorMessage,
  fetchWithAuth
} from '@/lib/api';
import {
  buildManualSaleInsuranceFields,
  calculateManualSaleDiscount,
  calculateManualSaleGrandTotal,
  calculateManualSaleTotals,
  isCompleteManualSaleAddress,
  normalizeManualSaleSellerId,
} from '@/utils/manualSale';
import type { Carrier } from '@/utils/carrier';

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

const buildUrl = (path: string) => (websiteBackendHost ? `${websiteBackendHost}${path}` : '');

const request = async (endpoint: string, body: Record<string, unknown> = {}): Promise<Response> => {
  const accessToken = getAccessToken();
  if (!endpoint || !backendClientId) {
    throw new Error('Configuração do serviço indisponível.');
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
  discount?: CatalogDiscount,
  /** Transportadora escolhida; fica guardada até o pagamento. Sem ela, vale a regra do estado. */
  carrier?: Carrier | null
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
  if (carrier) {
    body.carrier = carrier;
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
  insuranceValue?: number;
  shippingValue?: number;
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
  /** Transportadora da etiqueta; sem ela, o backend segue a regra do estado. */
  carrier?: Carrier | null;
  saleOrderId?: number;
  paymentId?: number;
  /** Como o cliente pagou (Pix, cartão, fiado). Sem ele, a venda segue como "Dinheiro". */
  paymentTerms?: SalePaymentTermsBody | null;
}

/** Corpo payment_terms das rotas de venda manual. */
export interface SalePaymentTermsBody {
  method: 'pix' | 'credit_card' | 'fiado';
  account_id: number | null;
  installments: number;
  due_date: string | null;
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

export const buildManualSalePayload = (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleOptions
): Record<string, unknown> => {
  const sellerPhone = options.sellerPhone?.replace(/\D/g, '') || '';
  const currentUserId = getCurrentUserId();
  const includeDeliveryFlag = Boolean((options as any).includeDelivery);
  const body: Record<string, unknown> = {
    user_phone: sellerPhone || phone.replace(/\D/g, ''),
    catalog_id: CATALOG_ID,
    include_insurance: options.includeInsurance,
    include_discount: !!options.discount,
    products: products.map((product) => ({
      id: String(product.id),
      quantity: product.quantity,
    })),
  };

  if (options.clientId && options.clientId > 0) {
    body.client_id = options.clientId;
  }

  const sellerId = normalizeManualSaleSellerId(options.sellerId);
  if (sellerId !== undefined) body.seller_id = sellerId;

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

  if (options.includeInsurance && options.insuranceValue != null) {
    Object.assign(body, buildManualSaleInsuranceFields(true, options.insuranceValue));
  }
  if (includeDeliveryFlag) {
    body.shipping_value = options.shippingValue ?? 0;
  }

  return body;
};

export const registerManualSaleWithFreight = async (
  products: ManualCatalogProduct[],
  phone: string,
  options: ManualSaleFreightOptions
): Promise<void> => {
  const sellerId = normalizeManualSaleSellerId(options.sellerId);
  if (sellerId === undefined || !options.sellerUserId?.trim() || !options.sellerPhone?.replace(/\D/g, '')) {
    throw new Error('Vendedor responsável inválido para registrar a venda com frete.');
  }
  if (!options.idempotencyKey.trim()) {
    throw new Error('Não foi possível preparar a venda com frete. Tente novamente.');
  }
  if (
    options.includeDelivery
    && (!options.clientId || options.clientId <= 0)
    && !isCompleteManualSaleAddress(options.deliveryAddress)
  ) {
    throw new Error('Informe o endereço completo antes de ativar o Melhor Envio.');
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

  const totals = calculateManualSaleTotals(
    items.map((item) => ({ price: item.itemPrice, quantity: item.quantity }))
  );
  const insuranceFields = buildManualSaleInsuranceFields(
    options.includeInsurance,
    options.insuranceValue
  );
  const shippingValue = options.includeDelivery ? options.shippingValue ?? 0 : 0;
  const grossTotal = calculateManualSaleGrandTotal(
    totals.subtotal,
    shippingValue,
    insuranceFields.insurance_value
  );
  const discountAmount = calculateManualSaleDiscount(grossTotal, options.discount);
  const grandTotal = calculateManualSaleGrandTotal(grossTotal - discountAmount, 0, 0);

  const body: Record<string, unknown> = {
    phone: cleanPhone,
    client_name: options.clientName,
    user_phone: options.sellerPhone?.replace(/\D/g, '') || '',
    user_id: options.sellerUserId,
    seller_id: sellerId,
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
    ...insuranceFields,
    shipping_value: shippingValue,
    carrier: options.includeDelivery ? options.carrier ?? null : null,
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
      total: { BRL: grandTotal },
      subtotal: { BRL: totals.subtotal },
    },
    send_products_to_client: false,
    idempotency_key: options.idempotencyKey,
  };

  // Cliente já cadastrado: o backend usa o endereço salvo dele quando o formulário vem vazio.
  if (options.clientId && options.clientId > 0) {
    body.client_id = options.clientId;
  }
  if (options.saleOrderId != null) {
    body.sale_order_id = options.saleOrderId;
  }
  if (options.paymentId != null) {
    body.payment_id = options.paymentId;
  }

  if (!options.includeDelivery) {
    body.situacao = 'semfrete';
  }
  if (options.paymentTerms) {
    body.payment_terms = options.paymentTerms;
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
  const sellerId = normalizeManualSaleSellerId(options.sellerId);
  if (sellerId === undefined || !options.sellerUserId?.trim() || !options.sellerPhone?.replace(/\D/g, '')) {
    throw new Error('Vendedor responsável inválido para registrar a venda manual.');
  }

  const payload = buildManualSalePayload(products, phone, {
    ...options,
    sendProductsToClient: false,
  });
  if (options.idempotencyKey) {
    payload.idempotency_key = options.idempotencyKey;
  }
  if (options.paymentTerms) {
    payload.payment_terms = options.paymentTerms;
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
  options: ManualSaleOptions,
  carrier?: Carrier | null
): Promise<void> => {
  // O backend recebe o destinatário em phone (repassa à Hyperflow como user_phone).
  const body = {
    ...buildManualSalePayload(products, phone, options),
    phone: phone.replace(/\D/g, ''),
    ...(carrier ? { carrier } : {}),
  };
  const response = await request(buildUrl('/catalog/send_manual_catalog'), body);
  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao enviar catálogo manual.');
  }
};
