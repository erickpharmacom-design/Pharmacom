import { products, productGroups, suppliers } from '@/mocks/products';
import { Product, ProductGroup, Supplier } from '@/types/domain';

export const getProducts = async (): Promise<Product[]> => products;
export const getProductGroups = async (): Promise<ProductGroup[]> => productGroups;
export const getSuppliers = async (): Promise<Supplier[]> => suppliers;

const getEnv = (key: string) => import.meta.env[key as keyof ImportMetaEnv] as string | undefined;
const ACCESS_KEY = 'pharmacom_access_token';

const backendHost = getEnv('VITE_BACKEND_HOST') || getEnv('BACKEND_HOST');
const backendClientId = getEnv('VITE_BACKEND_CLIENT_ID') || getEnv('BACKEND_CLIENT_ID');
const websiteBackendHost = backendHost ? `${backendHost.replace(/\/$/, '')}/website` : '';

const DEFAULT_CREATE_PRODUCT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/create-product';
const CREATE_PRODUCT_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/catalog/create-product`
  : DEFAULT_CREATE_PRODUCT_ENDPOINT;

const DEFAULT_LIST_PRODUCTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/list_products';
const LIST_PRODUCTS_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/catalog/list_products`
  : DEFAULT_LIST_PRODUCTS_ENDPOINT;

const DEFAULT_GET_PRODUCT_GROUPS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/get_product_groups';
const GET_PRODUCT_GROUPS_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/catalog/get_product_groups`
  : DEFAULT_GET_PRODUCT_GROUPS_ENDPOINT;

const DEFAULT_CREATE_PRODUCT_GROUP_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/create_product_group';
const CREATE_PRODUCT_GROUP_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/catalog/create_product_group`
  : DEFAULT_CREATE_PRODUCT_GROUP_ENDPOINT;

const DEFAULT_WEBSITE_CLIENT_ID = 1;

export interface CreateProductInput {
  code: string;
  barcode: string | null;
  name: string;
  product_type: string;
  unit_type: string | null;
  is_service: boolean;
  cost_price: string;
  margin_percent: string;
  sale_price: string;
  minimum_stock: string;
  notes: string | null;
  is_active: boolean;
  supplier_id: number;
  group_id: number;
  image_url: string | null;
}

export interface ProductGroupOption {
  id: number;
  name: string;
  description?: string;
  isActive: boolean;
}

export interface CreateProductGroupInput {
  name: string;
  description?: string;
  isActive?: boolean;
}

const getAccessToken = () => {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(ACCESS_KEY) || '';
};

const parseNumberSafe = (value: unknown, fallback = 0) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'string') {
    const normalized = value.trim();
    if (!normalized) return fallback;

    const raw = normalized.replace(/[^\d,.-]/g, '');
    if (!raw) return fallback;

    const hasComma = raw.includes(',');
    const hasDot = raw.includes('.');

    let candidate = raw;
    if (hasComma && hasDot) {
      candidate = raw.replace(/\./g, '').replace(',', '.');
    } else if (hasComma) {
      candidate = raw.replace(',', '.');
    }

    const parsed = Number(candidate);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  if (typeof value === 'boolean' || value == null) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const getErrorMessage = (data: unknown) => {
  if (!data || typeof data !== 'object') return undefined;
  const value = data as Record<string, unknown>;
  const payload = Array.isArray(value.payload) ? value.payload[0] : null;
  const payloadMessage =
    payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>).message
      : undefined;
  if (typeof payloadMessage === 'string') return payloadMessage;
  const message = value.message;
  return typeof message === 'string' ? message : undefined;
};

const requestWithProductsMiddleware = async ({
  endpoint,
  body
}: {
  endpoint: string;
  body: BodyInit;
}) => {
  if (!backendClientId) {
    throw new Error('Configuracao do servico indisponivel. Tente novamente em instantes.');
  }

  const accessToken = getAccessToken();

  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    body
  });
};

const extractProductGroups = (data: unknown): ProductGroupOption[] | null => {
  if (Array.isArray(data)) {
    return data
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const record = item as Record<string, unknown>;
        const id = Number(record.id);
        const name = typeof record.name === 'string' ? record.name.trim() : '';
        if (!Number.isFinite(id) || !name) return null;
        return {
          id,
          name,
          description:
            typeof record.description === 'string' ? record.description : undefined,
          isActive:
            typeof record.is_active === 'boolean' ? record.is_active : true
        } as ProductGroupOption;
      })
      .filter((item): item is ProductGroupOption => Boolean(item));
  }

  if (!data || typeof data !== 'object') return null;
  const source = data as Record<string, unknown>;
  const body = source.body;
  if (Array.isArray(body)) return extractProductGroups(body);
  const payload = source.payload;
  if (Array.isArray(payload)) return extractProductGroups(payload);
  const returned = source.return;
  if (Array.isArray(returned)) return extractProductGroups(returned);
  if (returned && typeof returned === 'object') {
    const returnedObject = returned as Record<string, unknown>;
    if (Array.isArray(returnedObject.items)) return extractProductGroups(returnedObject.items);
    if (Array.isArray(returnedObject.groups)) return extractProductGroups(returnedObject.groups);
  }

  return null;
};

const extractProducts = (data: unknown): Product[] | null => {
  const mapRecordToProduct = (record: Record<string, unknown>, index: number): Product | null => {
    const code =
      (typeof record.code === 'string' ? record.code : '').trim() ||
      `P${index + 1}`;
    const name =
      (typeof record.name === 'string' ? record.name : '').trim() ||
      `Produto ${index + 1}`;
    const id = String(record.id ?? code);
    const groupId = String(record.group_id ?? record.groupId ?? '');
    const supplierId = String(record.supplier_id ?? record.supplierId ?? '');
    const salePrice = parseNumberSafe(
      record.sale_price ?? record.price ?? record.salePrice ?? record.p_sale_price,
      0
    );
    const costPrice = parseNumberSafe(
      record.cost_price ?? record.costPrice ?? record.p_cost_price,
      0
    );
    const stock = parseNumberSafe(
      record.stock ??
        record.quantity ??
        record.current_stock ??
        record.total_stock ??
        record.available_stock ??
        record.balance ??
        record.qty ??
        record.minimum_stock,
      0
    );
    const minimumStock = parseNumberSafe(record.minimum_stock, 0);
    const isActive =
      typeof record.is_active === 'boolean'
        ? record.is_active
        : String(record.status ?? '').toLowerCase() !== 'inativo';

    return {
      id,
      name,
      code,
      groupId,
      supplierId,
      costPrice,
      price: salePrice,
      margin: salePrice > 0 ? (salePrice - costPrice) / salePrice : 0,
      stock,
      minimumStock,
      status: isActive ? 'ativo' : 'inativo'
    };
  };

  if (Array.isArray(data)) {
    return data
      .map((item, index) => {
        if (!item || typeof item !== 'object') return null;
        return mapRecordToProduct(item as Record<string, unknown>, index);
      })
      .filter((item): item is Product => Boolean(item));
  }

  if (!data || typeof data !== 'object') return null;
  const source = data as Record<string, unknown>;
  const plainData = source.data;
  if (Array.isArray(plainData)) return extractProducts(plainData);
  const body = source.body;
  if (Array.isArray(body)) return extractProducts(body);
  const payload = source.payload;
  if (Array.isArray(payload)) return extractProducts(payload);
  const returned = source.return;
  if (Array.isArray(returned)) return extractProducts(returned);
  if (returned && typeof returned === 'object') {
    const returnedObject = returned as Record<string, unknown>;
    if (Array.isArray(returnedObject.items)) return extractProducts(returnedObject.items);
    if (Array.isArray(returnedObject.products)) return extractProducts(returnedObject.products);
  }

  return null;
};

const parseCreatedProductGroupId = (data: unknown): number | null => {
  if (!data || typeof data !== 'object') return null;
  const source = data as Record<string, unknown>;

  const tryReadId = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const possibleIdKeys = ['id', 'group_id', 'product_group_id', 'catalog_group_id'];
  const findIdDeep = (node: unknown, depth = 0): number | null => {
    if (depth > 5 || node == null) return null;
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findIdDeep(item, depth + 1);
        if (found != null) return found;
      }
      return null;
    }
    if (typeof node !== 'object') return null;

    const objectNode = node as Record<string, unknown>;
    for (const key of possibleIdKeys) {
      if (key in objectNode) {
        const found = tryReadId(objectNode[key]);
        if (found != null) return found;
      }
    }
    for (const value of Object.values(objectNode)) {
      const found = findIdDeep(value, depth + 1);
      if (found != null) return found;
    }
    return null;
  };

  return findIdDeep(source);
};

export const getProductsCatalog = async (): Promise<Product[]> => {
  const PAGE_SIZE = 1000;
  const MAX_BATCHES = 50;

  const requestBatch = async (offset: number) => {
    const response = await requestWithProductsMiddleware({
      endpoint: LIST_PRODUCTS_ENDPOINT,
      body: JSON.stringify({
        p_search: '',
        p_group_id: null,
        p_supplier_id: null,
        p_is_active: null,
        p_limit: PAGE_SIZE,
        p_offset: offset
      })
    });
    const data = (await response.json().catch(() => null)) as unknown;
    const items = extractProducts(data);
    return { response, data, items };
  };

  const allProducts = new Map<string, Product>();

  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    const nextBatch = await requestBatch(batch * PAGE_SIZE);
    if (!nextBatch.response.ok || !nextBatch.items) {
      throw new Error(getErrorMessage(nextBatch.data) || 'Falha ao listar produtos.');
    }
    if (nextBatch.items.length === 0) break;

    let hasNew = false;
    nextBatch.items.forEach((item) => {
      if (!allProducts.has(item.id)) hasNew = true;
      allProducts.set(item.id, item);
    });

    if (!hasNew || nextBatch.items.length < PAGE_SIZE) break;
  }

  return Array.from(allProducts.values());
};

export const getProductGroupsCatalog = async ({
  page = 1,
  limit = 50,
  clientId = DEFAULT_WEBSITE_CLIENT_ID
}: {
  page?: number;
  limit?: number;
  clientId?: number;
} = {}): Promise<ProductGroupOption[]> => {
  const response = await requestWithProductsMiddleware({
    endpoint: GET_PRODUCT_GROUPS_ENDPOINT,
    body: JSON.stringify({
      client_id: clientId,
      limit,
      page
    })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const groups = extractProductGroups(data);

  if (!response.ok || !groups) {
    throw new Error(getErrorMessage(data) || 'Falha ao listar grupos de produto.');
  }

  return groups;
};

export const createProductGroup = async (
  input: CreateProductGroupInput
): Promise<number> => {
  const response = await requestWithProductsMiddleware({
    endpoint: CREATE_PRODUCT_GROUP_ENDPOINT,
    body: JSON.stringify({
      name: input.name.trim(),
      description: input.description?.trim() || null,
      is_active: input.isActive ?? true
    })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const createdId = parseCreatedProductGroupId(data);

  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao criar grupo de produto.');
  }

  if (createdId == null) {
    throw new Error('Grupo criado com sucesso.');
  }

  return createdId;
};

export const createProduct = async (input: CreateProductInput): Promise<void> => {
  if (!Number.isFinite(input.supplier_id) || !Number.isInteger(input.supplier_id)) {
    throw new Error('Fornecedor inválido. Selecione um fornecedor existente.');
  }

  if (!Number.isFinite(input.group_id) || !Number.isInteger(input.group_id)) {
    throw new Error('Grupo inválido. Selecione um grupo existente.');
  }

  const response = await requestWithProductsMiddleware({
    endpoint: CREATE_PRODUCT_ENDPOINT,
    body: JSON.stringify(input)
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
    throw new Error(getErrorMessage(data) || 'Falha ao criar produto no catálogo.');
  }
};

