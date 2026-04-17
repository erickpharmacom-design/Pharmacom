import { products, productGroups, suppliers } from '@/mocks/products';
import { Product, ProductGroup, Supplier } from '@/types/domain';

export const getProducts = async (): Promise<Product[]> =>
  products.filter((product) => product.status !== 'inativo');
export const getProductGroups = async (): Promise<ProductGroup[]> => productGroups;
export const getSuppliers = async (): Promise<Supplier[]> =>
  suppliers.filter((supplier) => supplier.isActive !== false);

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
const DEFAULT_UPDATE_PRODUCT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/update_product';
const UPDATE_PRODUCT_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/catalog/update_product`
  : DEFAULT_UPDATE_PRODUCT_ENDPOINT;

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

export interface CreateProductInput {
  code: string;
  name: string;
  cost_price: number;
  margin_percent: number;
  supplier_id: number;
  group_id: number;
}

export interface UpdateProductInput {
  id: number;
  code: string;
  name: string;
  cost_price: number;
  margin_percent: number;
  supplier_id: number | null;
  group_id: number;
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

interface GetProductsCatalogPageInput {
  page?: number;
  offset?: number;
  limit?: number;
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
        const id = Number(record.id ?? record.group_id ?? record.product_group_id);
        const name =
          typeof record.name === 'string'
            ? record.name.trim()
            : typeof record.group_name === 'string'
              ? record.group_name.trim()
              : typeof record.product_group_name === 'string'
                ? record.product_group_name.trim()
                : '';
        if (!Number.isFinite(id) || !name) return null;
        return {
          id,
          name,
          description:
            typeof record.description === 'string'
              ? record.description
              : typeof record.group_description === 'string'
                ? record.group_description
                : undefined,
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
    if (Array.isArray(returnedObject.records)) return extractProductGroups(returnedObject.records);
  }

  return null;
};

const extractProducts = (data: unknown): Product[] | null => {
  const mapRecordToProduct = (record: Record<string, unknown>, index: number): Product | null => {
    const groupObject =
      record.group && typeof record.group === 'object'
        ? (record.group as Record<string, unknown>)
        : null;
    const code =
      (typeof record.code === 'string' ? record.code : '').trim() ||
      `P${index + 1}`;
    const name =
      (typeof record.name === 'string' ? record.name : '').trim() ||
      `Produto ${index + 1}`;
    const id = String(record.id ?? code);
    const groupId = String(
      record.group_id ??
        record.groupId ??
        record.p_group_id ??
        groupObject?.id ??
        groupObject?.group_id ??
        ''
    ).trim();
    const groupName =
      typeof record.group_name === 'string'
        ? record.group_name.trim()
        : typeof record.groupName === 'string'
          ? record.groupName.trim()
          : typeof record.p_group_name === 'string'
            ? record.p_group_name.trim()
            : typeof record.group_title === 'string'
              ? record.group_title.trim()
              : typeof groupObject?.name === 'string'
                ? groupObject.name.trim()
                : typeof groupObject?.group_name === 'string'
                  ? groupObject.group_name.trim()
                  : typeof groupObject?.title === 'string'
                    ? groupObject.title.trim()
                    : typeof record.category_name === 'string'
                      ? record.category_name.trim()
                      : typeof record.category === 'string'
                        ? record.category.trim()
                        : '';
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
        record.p_stock ??
        record.product_stock ??
        record.quantity ??
        record.p_quantity ??
        record.p_current_stock ??
        record.current_balance ??
        record.stock_quantity ??
        record.quantity_stock ??
        record.current_quantity ??
        record.current_stock ??
        record.total_stock ??
        record.available_stock ??
        record.on_hand ??
        record.in_stock ??
        record.inventory_qty ??
        record.balance ??
        record.qtd ??
        record.qtde ??
        record.qty ??
        record.minimum_stock,
      0
    );
    const minimumStock = parseNumberSafe(
      record.minimum_stock ??
        record.p_minimum ??
        record.min_stock ??
        record.minimumStock ??
        record.p_minimum_stock ??
        record.p_min_stock ??
        record.minimum_quantity ??
        record.min_quantity ??
        record.stock_minimum ??
        record.stock_minimo ??
        record.estoque_minimo,
      0
    );
    const isActive =
      typeof record.is_active === 'boolean'
        ? record.is_active
        : String(record.status ?? '').toLowerCase() !== 'inativo';

    return {
      id,
      name,
      code,
      groupId,
      groupName: groupName || undefined,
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
  const MAX_BATCHES = 120;

  const requestPage = async (offset: number, limit = PAGE_SIZE) =>
    getProductsCatalogPage({
      offset,
      limit
    });

  const firstBatch = await requestPage(0, PAGE_SIZE);

  const allProducts = new Map<string, Product>();
  firstBatch.items.forEach((item) => {
    allProducts.set(item.id, item);
  });

  if (firstBatch.items.length === 0) {
    return [];
  }

  const secondRecordBatch = await requestPage(PAGE_SIZE, PAGE_SIZE);

  const likelyPageOffsetMode =
    firstBatch.items.length === PAGE_SIZE && secondRecordBatch.items.length === 0;

  const step = likelyPageOffsetMode ? 1 : PAGE_SIZE;
  let currentOffset = likelyPageOffsetMode ? 1 : PAGE_SIZE;
  let noNewDataStreak = 0;

  if (!likelyPageOffsetMode && secondRecordBatch.items.length > 0) {
    let hasNew = false;
    secondRecordBatch.items.forEach((item) => {
      if (!allProducts.has(item.id)) hasNew = true;
      allProducts.set(item.id, item);
    });
    if (!hasNew) {
      noNewDataStreak = 1;
    }
    currentOffset += step;
  }

  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    const nextPage = await requestPage(currentOffset, PAGE_SIZE);

    if (nextPage.items.length === 0) {
      break;
    }

    let hasNew = false;
    nextPage.items.forEach((item) => {
      if (!allProducts.has(item.id)) hasNew = true;
      allProducts.set(item.id, item);
    });

    if (!hasNew) {
      noNewDataStreak += 1;
      if (noNewDataStreak >= 2) {
        break;
      }
    } else {
      noNewDataStreak = 0;
    }

    currentOffset += step;
  }

  return Array.from(allProducts.values()).filter((product) => product.status !== 'inativo');
};

export const getProductsCatalogPage = async ({
  page = 1,
  offset,
  limit = 100
}: GetProductsCatalogPageInput): Promise<{ items: Product[] }> => {
  const safeLimit = Math.max(1, limit);
  const safePage = Math.max(1, page);
  const safeOffset =
    typeof offset === 'number' && Number.isFinite(offset)
      ? Math.max(0, Math.trunc(offset))
      : (safePage - 1) * safeLimit;

  const response = await requestWithProductsMiddleware({
    endpoint: LIST_PRODUCTS_ENDPOINT,
    body: JSON.stringify({
      p_search: '',
      p_group_id: null,
      p_supplier_id: null,
      p_is_active: null,
      p_limit: safeLimit,
      p_offset: safeOffset
    })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const items = extractProducts(data);

  if (!response.ok || !items) {
    throw new Error(getErrorMessage(data) || 'Falha ao listar produtos.');
  }

  return {
    items: items.filter((product) => product.status !== 'inativo')
  };
};

export const getProductGroupsCatalog = async ({
  page = 1,
  limit = 50
}: {
  page?: number;
  limit?: number;
} = {}): Promise<ProductGroupOption[]> => {
  const MAX_PAGES = 1000;
  const allGroups = new Map<number, ProductGroupOption>();

  for (let currentPage = page; currentPage < page + MAX_PAGES; currentPage += 1) {
    const response = await requestWithProductsMiddleware({
      endpoint: GET_PRODUCT_GROUPS_ENDPOINT,
      body: JSON.stringify({
        client_id: 1,
        limit,
        page: currentPage
      })
    });

    const data = (await response.json().catch(() => null)) as unknown;
    const groups = extractProductGroups(data);

    if (!response.ok || !groups) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar grupos de produto.');
    }

    if (groups.length === 0) break;

    groups.forEach((group) => {
      if (group.isActive !== false) {
        allGroups.set(group.id, group);
      }
    });

  }

  return Array.from(allGroups.values());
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
    body: JSON.stringify({
      code: input.code.trim(),
      name: input.name.trim(),
      cost_price: input.cost_price,
      margin_percent: input.margin_percent,
      group_id: input.group_id,
      supplier_id: input.supplier_id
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
    throw new Error(getErrorMessage(data) || 'Falha ao criar produto no catálogo.');
  }
};


export const updateProduct = async (input: UpdateProductInput): Promise<void> => {
  if (!Number.isFinite(input.id) || !Number.isInteger(input.id)) {
    throw new Error('ID de produto inválido para edição.');
  }

  if (!Number.isFinite(input.group_id) || !Number.isInteger(input.group_id)) {
    throw new Error('Grupo inválido. Selecione um grupo existente.');
  }

  if (
    input.supplier_id != null &&
    (!Number.isFinite(input.supplier_id) || !Number.isInteger(input.supplier_id))
  ) {
    throw new Error('Fornecedor inválido. Selecione um fornecedor existente.');
  }

  const response = await requestWithProductsMiddleware({
    endpoint: UPDATE_PRODUCT_ENDPOINT,
    body: JSON.stringify({
      id: input.id,
      code: input.code.trim(),
      name: input.name.trim(),
      cost_price: input.cost_price,
      margin_percent: input.margin_percent,
      group_id: input.group_id,
      supplier_id: input.supplier_id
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
    throw new Error(getErrorMessage(data) || 'Falha ao atualizar produto no catálogo.');
  }
};
