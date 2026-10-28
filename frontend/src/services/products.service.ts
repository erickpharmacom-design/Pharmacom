import { products, productGroups, suppliers } from '@/mocks/products';
import { Product, ProductGroup, Supplier } from '@/types/domain';
import { sanitizeDateLikeFields } from '@/utils/payloadGuards';
import { calculateSalesMarginRatio } from '@/utils/profitability';
import {
  backendClientId,
  catalogWebsiteHost,
  websiteBackendHost,
  getAccessToken,
  getErrorMessage,
  notifyUnauthorized,
  parseNumberSafe,
  fetchWithAuth
} from '@/lib/api';

export const getProducts = async (): Promise<Product[]> =>
  products.filter((product) => product.status !== 'inativo');
export const getProductGroups = async (): Promise<ProductGroup[]> => productGroups;
export const getSuppliers = async (): Promise<Supplier[]> =>
  suppliers.filter((supplier) => supplier.isActive !== false);

const DEFAULT_CREATE_PRODUCT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/create-product';
const CREATE_PRODUCT_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/create-product`
  : DEFAULT_CREATE_PRODUCT_ENDPOINT;
const DEFAULT_UPDATE_PRODUCT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/update_product';
const UPDATE_PRODUCT_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/update_product`
  : DEFAULT_UPDATE_PRODUCT_ENDPOINT;
const DEFAULT_UPDATE_MINIMUM_STOCK_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/update_minimum_stock_service_role';
const UPDATE_MINIMUM_STOCK_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/update_minimum_stock_service_role`
  : DEFAULT_UPDATE_MINIMUM_STOCK_ENDPOINT;

const DEFAULT_LIST_PRODUCTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/list_products';
const LIST_PRODUCTS_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/list_products`
  : DEFAULT_LIST_PRODUCTS_ENDPOINT;
const DEFAULT_SEARCH_PRODUCTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/search_products';
const SEARCH_PRODUCTS_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/search_products`
  : DEFAULT_SEARCH_PRODUCTS_ENDPOINT;

const DEFAULT_GET_PRODUCT_GROUPS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/get_product_groups';
const GET_PRODUCT_GROUPS_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/get_product_groups`
  : DEFAULT_GET_PRODUCT_GROUPS_ENDPOINT;

const DEFAULT_CREATE_PRODUCT_GROUP_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/create_product_group';
const CREATE_PRODUCT_GROUP_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/create_product_group`
  : DEFAULT_CREATE_PRODUCT_GROUP_ENDPOINT;
const DEFAULT_CREATE_BRAND_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/create_brand';
const CREATE_BRAND_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/create_brand`
  : DEFAULT_CREATE_BRAND_ENDPOINT;
// Edição de marca usa a mesma rota, mas só a Hyperflow sabe editar (o banco não tem função para isso).
const UPDATE_BRAND_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/catalog/create_brand`
  : DEFAULT_CREATE_BRAND_ENDPOINT;
const DEFAULT_LIST_ACTIVE_BRANDS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/list_active_brands';
const LIST_ACTIVE_BRANDS_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/list_active_brands`
  : DEFAULT_LIST_ACTIVE_BRANDS_ENDPOINT;
const DEFAULT_DEACTIVATE_BRAND_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/deactivate_brand_service_role';
const DEACTIVATE_BRAND_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/deactivate_brand_service_role`
  : DEFAULT_DEACTIVATE_BRAND_ENDPOINT;
const DEFAULT_DELETE_PRODUCT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/catalog/delete_product';
const DELETE_PRODUCT_ENDPOINT = catalogWebsiteHost
  ? `${catalogWebsiteHost}/catalog/delete_product`
  : DEFAULT_DELETE_PRODUCT_ENDPOINT;

export interface CreateProductInput {
  code: string;
  name: string;
  description?: string | null;
  brand?: string | null;
  brand_id?: number | null;
  barcode?: string | null;
  product_type?: string | null;
  unit_type?: string | null;
  is_service?: boolean;
  cost_price: number;
  sale_price?: number;
  /** Margem sobre a venda, em percentual de 0 a 100. Não é markup. */
  margin_percent: number;
  minimum_stock?: number;
  supplier_id: number;
  group_id: number;
  notes?: string | null;
  image_url?: string | null;
  is_active?: boolean;
  replenishment_interval_days?: number | null;
  replenishment_cadence_label?: string | null;
  replenishment_reminder_lead_days?: number | null;
  replenishment_is_recurring?: boolean | null;
  replenishment_notes?: string | null;
}

export interface UpdateProductInput {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  brand?: string | null;
  brand_id?: number | null;
  barcode?: string | null;
  product_type?: string | null;
  unit_type?: string | null;
  is_service?: boolean;
  cost_price: number;
  sale_price?: number;
  /** Margem sobre a venda, em percentual de 0 a 100. Não é markup. */
  margin_percent: number;
  minimum_stock?: number;
  supplier_id: number | null;
  group_id: number;
  notes?: string | null;
  image_url?: string | null;
  is_active?: boolean;
  replenishment_interval_days?: number | null;
  replenishment_cadence_label?: string | null;
  replenishment_reminder_lead_days?: number | null;
  replenishment_is_recurring?: boolean | null;
  replenishment_notes?: string | null;
}

export interface UpdateMinimumStockInput {
  productId: number;
  minimumStock: number;
}

export interface ProductGroupOption {
  id: number;
  name: string;
  description?: string;
  isActive: boolean;
}

export interface ProductBrandOption {
  id: number;
  name: string;
  description?: string;
  logoUrl?: string | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateProductGroupInput {
  name: string;
  description?: string;
  isActive?: boolean;
}

export interface CreateBrandInput {
  name: string;
  description?: string;
  logo_url?: string | null;
  is_active?: boolean;
}

export interface UpdateBrandInput extends CreateBrandInput {
  id: number;
}

interface GetProductsCatalogPageInput {
  page?: number;
  offset?: number;
  limit?: number;
}

interface SearchProductsInput {
  search: string;
  limit?: number;
}

type ProductsPageResponse = { items: Product[] };

const PRODUCTS_PAGE_CACHE_TTL_MS = 120_000;
const PRODUCTS_CATALOG_CACHE_TTL_MS = 120_000;
const BRANDS_CACHE_TTL_MS = 300_000;

let productsCatalogCache: { value: Product[]; expiresAt: number } | null = null;
let productsCatalogInFlight: Promise<Product[]> | null = null;
const productsPageCache = new Map<string, { value: ProductsPageResponse; expiresAt: number }>();
const productsPageInFlight = new Map<string, Promise<ProductsPageResponse>>();
let activeBrandsCache: { value: ProductBrandOption[]; expiresAt: number } | null = null;
let activeBrandsInFlight: Promise<ProductBrandOption[]> | null = null;

const cloneProducts = (items: Product[]) => items.map((item) => ({ ...item }));
const cloneBrands = (items: ProductBrandOption[]) => items.map((item) => ({ ...item }));
const cloneProductsPage = (response: ProductsPageResponse): ProductsPageResponse => ({
  items: cloneProducts(response.items)
});

export const clearProductsCatalogCache = () => {
  productsCatalogCache = null;
  productsCatalogInFlight = null;
  productsPageCache.clear();
  productsPageInFlight.clear();
  activeBrandsCache = null;
  activeBrandsInFlight = null;
};

const requestWithProductsMiddleware = async ({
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
    clearProductsCatalogCache();
    throw new Error('Sessão encerrada. Faça login novamente.');
  }

  return response;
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

const extractActiveBrands = (data: unknown): ProductBrandOption[] | null => {
  const normalizeBrand = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const results = new Map<string, ProductBrandOption>();

  const readBrandFromRecord = (record: Record<string, unknown>): ProductBrandOption | null => {
    const direct =
      normalizeBrand(record.brand) ||
      normalizeBrand(record.brand_name) ||
      normalizeBrand(record.marca) ||
      normalizeBrand(record.name) ||
      normalizeBrand(record.label) ||
      normalizeBrand(record.title) ||
      normalizeBrand(record.brandLabel) ||
      normalizeBrand(record.brand_title);
    const id = Number(record.id ?? record.brand_id ?? record.brandId ?? record.p_brand_id);
    const isActive = typeof record.is_active === 'boolean' ? record.is_active : true;
    const isDeleted = typeof record.is_deleted === 'boolean' ? record.is_deleted : false;
    if (direct && isActive && !isDeleted) {
      return {
        id: Number.isFinite(id) ? id : 0,
        name: direct,
        description: typeof record.description === 'string' ? record.description : undefined,
        logoUrl: typeof record.logo_url === 'string' ? record.logo_url : null,
        isActive,
        createdAt: typeof record.created_at === 'string' ? record.created_at : undefined,
        updatedAt: typeof record.updated_at === 'string' ? record.updated_at : undefined
      };
    }

    const keys = Object.keys(record);
    const hasBrandHint = keys.some((key) => {
      const lowered = key.toLowerCase();
      return lowered.includes('brand') || lowered.includes('marca');
    });

    if (hasBrandHint) {
      const name =
        (isActive && !isDeleted ? normalizeBrand(record.name) : '') ||
        (isActive && !isDeleted ? normalizeBrand(record.label) : '') ||
        (isActive && !isDeleted ? normalizeBrand(record.title) : '');
      if (!name) return null;
      return {
        id: Number.isFinite(id) ? id : 0,
        name,
        description: typeof record.description === 'string' ? record.description : undefined,
        logoUrl: typeof record.logo_url === 'string' ? record.logo_url : null,
        isActive,
        createdAt: typeof record.created_at === 'string' ? record.created_at : undefined,
        updatedAt: typeof record.updated_at === 'string' ? record.updated_at : undefined
      };
    }

    // Dedicated list endpoints sometimes return compact records like { id, name }.
    if (keys.length <= 3) {
      const name =
        (isActive && !isDeleted ? normalizeBrand(record.name) : '') ||
        (isActive && !isDeleted ? normalizeBrand(record.label) : '');
      if (!name) return null;
      return {
        id: Number.isFinite(id) ? id : 0,
        name,
        logoUrl: typeof record.logo_url === 'string' ? record.logo_url : null,
        isActive,
        createdAt: typeof record.created_at === 'string' ? record.created_at : undefined,
        updatedAt: typeof record.updated_at === 'string' ? record.updated_at : undefined
      };
    }

    return null;
  };

  const visit = (node: unknown, depth = 0) => {
    if (depth > 8 || node == null) return;

    if (Array.isArray(node)) {
      node.forEach((item) => visit(item, depth + 1));
      return;
    }

    if (typeof node !== 'object') return;
    const objectNode = node as Record<string, unknown>;
    const brand = readBrandFromRecord(objectNode);
    if (brand) {
      const key = brand.id ? String(brand.id) : brand.name.toLowerCase();
      results.set(key, brand);
    }

    Object.values(objectNode).forEach((value) => {
      if (value && (Array.isArray(value) || typeof value === 'object')) {
        visit(value, depth + 1);
      }
    });
  };

  visit(data);

  if (results.size === 0) return null;
  return Array.from(results.values());
};

const extractProducts = (data: unknown): Product[] | null => {
  const mapRecordToProduct = (record: Record<string, unknown>, index: number): Product | null => {
    const groupObject =
      record.group && typeof record.group === 'object'
        ? (record.group as Record<string, unknown>)
        : null;
    const rawId = String(
      record.id ?? record.p_id ?? record.product_id ?? record.productId ?? record.item_id ?? ''
    ).trim();
    const code =
      (typeof record.code === 'string' ? record.code : '').trim() ||
      (typeof record.product_code === 'string' ? record.product_code : '').trim() ||
      (typeof record.item_code === 'string' ? record.item_code : '').trim() ||
      rawId ||
      `P${index + 1}`;
    const name =
      (typeof record.name === 'string' ? record.name : '').trim() ||
      (typeof record.product_name === 'string' ? record.product_name : '').trim() ||
      (typeof record.item_name === 'string' ? record.item_name : '').trim() ||
      (typeof record.public_name === 'string' ? record.public_name : '').trim() ||
      (typeof record.short_name === 'string' ? record.short_name : '').trim() ||
      (typeof record.nome === 'string' ? record.nome : '').trim() ||
      `Produto ${index + 1}`;
    const id = rawId || code;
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
    const brandObject =
      record.brand && typeof record.brand === 'object'
        ? (record.brand as Record<string, unknown>)
        : null;
    const brandId = String(
      record.brand_id ??
        record.brandId ??
        record.p_brand_id ??
        brandObject?.id ??
        brandObject?.brand_id ??
        ''
    ).trim();
    const brand =
      typeof record.brand === 'string'
        ? record.brand.trim()
        : typeof record.brand_name === 'string'
          ? record.brand_name.trim()
          : typeof record.marca === 'string'
            ? record.marca.trim()
            : typeof brandObject?.name === 'string'
              ? brandObject.name.trim()
              : typeof brandObject?.brand_name === 'string'
                ? brandObject.brand_name.trim()
                : '';
    const barcode =
      typeof record.barcode === 'string'
        ? record.barcode.trim()
        : typeof record.bar_code === 'string'
          ? record.bar_code.trim()
          : '';
    const description =
      typeof record.description === 'string'
        ? record.description.trim()
        : typeof record.product_description === 'string'
          ? record.product_description.trim()
          : typeof record.active_ingredient === 'string'
            ? record.active_ingredient.trim()
            : typeof record.public_name === 'string'
              ? record.public_name.trim()
              : typeof record.short_name === 'string'
                ? record.short_name.trim()
          : typeof record.descricao === 'string'
            ? record.descricao.trim()
            : typeof record.desc === 'string'
              ? record.desc.trim()
              : '';
    const productType =
      typeof record.product_type === 'string'
        ? record.product_type.trim()
        : typeof record.productType === 'string'
          ? record.productType.trim()
          : '';
    const unitType =
      typeof record.unit_type === 'string'
        ? record.unit_type.trim()
        : typeof record.unitType === 'string'
          ? record.unitType.trim()
          : '';
    const notes =
      typeof record.notes === 'string'
        ? record.notes.trim()
        : typeof record.note === 'string'
          ? record.note.trim()
          : '';
    const imageUrl =
      typeof record.image_url === 'string'
        ? record.image_url.trim()
        : typeof record.imageUrl === 'string'
          ? record.imageUrl.trim()
          : '';
    const isService =
      typeof record.is_service === 'boolean'
        ? record.is_service
        : typeof record.isService === 'boolean'
          ? record.isService
          : false;
    const salePrice = parseNumberSafe(
      record.sale_price ?? record.price ?? record.salePrice ?? record.p_sale_price,
      0
    );
    const costPrice = parseNumberSafe(
      record.cost_price ??
        record.costPrice ??
        record.p_cost_price ??
        record.purchase_price ??
        record.unit_cost ??
        record.average_cost ??
        record.avg_cost ??
        record.last_cost ??
        record.preco_custo ??
        record.custo,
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
        record.qty,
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

    const replenishmentIntervalDays =
      record.replenishment_interval_days == null
        ? null
        : parseNumberSafe(record.replenishment_interval_days, 0);
    const replenishmentReminderLeadDays =
      record.replenishment_reminder_lead_days == null
        ? null
        : parseNumberSafe(record.replenishment_reminder_lead_days, 0);
    const replenishmentCadenceLabel =
      typeof record.replenishment_cadence_label === 'string'
        ? record.replenishment_cadence_label.trim() || null
        : null;
    const replenishmentNotes =
      typeof record.replenishment_notes === 'string'
        ? record.replenishment_notes.trim() || null
        : null;
    const replenishmentIsRecurring =
      typeof record.replenishment_is_recurring === 'boolean'
        ? record.replenishment_is_recurring
        : null;

    return {
      id,
      name,
      code,
      description: description || undefined,
      brand: brand || undefined,
      brandId: brandId || undefined,
      barcode: barcode || undefined,
      productType: productType || undefined,
      unitType: unitType || undefined,
      isService,
      groupId,
      groupName: groupName || undefined,
      supplierId,
      costPrice,
      price: salePrice,
      margin: calculateSalesMarginRatio(costPrice, salePrice),
      stock,
      minimumStock,
      notes: notes || undefined,
      imageUrl: imageUrl || undefined,
      status: isActive ? 'ativo' : 'inativo',
      replenishmentIntervalDays,
      replenishmentCadenceLabel,
      replenishmentReminderLeadDays,
      replenishmentIsRecurring,
      replenishmentNotes
    };
  };

  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed) return null;
    try {
      return extractProducts(JSON.parse(trimmed) as unknown);
    } catch {
      return null;
    }
  }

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
  const directProduct = mapRecordToProduct(source, 0);
  if (
    directProduct &&
    Object.keys(source).some((key) =>
      [
        'id',
        'product_id',
        'item_id',
        'name',
        'product_name',
        'item_name',
        'code',
        'product_code',
        'item_code'
      ].includes(key)
    ) &&
    !('success' in source && !('name' in source || 'product_name' in source || 'item_name' in source))
  ) {
    return [directProduct];
  }

  const plainData = source.data;
  if (Array.isArray(plainData)) return extractProducts(plainData);
  if (typeof plainData === 'string') return extractProducts(plainData);
  if (plainData && typeof plainData === 'object') {
    const productsFromData = extractProducts(plainData);
    if (productsFromData) return productsFromData;
  }
  const body = source.body;
  if (Array.isArray(body)) return extractProducts(body);
  if (typeof body === 'string') return extractProducts(body);
  if (body && typeof body === 'object') {
    const productsFromBody = extractProducts(body);
    if (productsFromBody) return productsFromBody;
  }
  const payload = source.payload;
  if (Array.isArray(payload)) return extractProducts(payload);
  if (typeof payload === 'string') return extractProducts(payload);
  if (payload && typeof payload === 'object') {
    const productsFromPayload = extractProducts(payload);
    if (productsFromPayload) return productsFromPayload;
  }
  const returned = source.return;
  if (Array.isArray(returned)) return extractProducts(returned);
  if (typeof returned === 'string') return extractProducts(returned);
  if (returned && typeof returned === 'object') {
    const returnedObject = returned as Record<string, unknown>;
    if (Array.isArray(returnedObject.items)) return extractProducts(returnedObject.items);
    if (Array.isArray(returnedObject.products)) return extractProducts(returnedObject.products);
    if (Array.isArray(returnedObject.records)) return extractProducts(returnedObject.records);
    if (Array.isArray(returnedObject.results)) return extractProducts(returnedObject.results);
    if (Array.isArray(returnedObject.matches)) return extractProducts(returnedObject.matches);
  }

  const nestedArrayKeys = ['items', 'products', 'records', 'results', 'matches', 'rows'];
  for (const key of nestedArrayKeys) {
    const nested = source[key];
    if (Array.isArray(nested)) return extractProducts(nested);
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

export const getProductsCatalog = async ({
  force = false
}: {
  force?: boolean;
} = {}): Promise<Product[]> => {
  if (!force) {
    const cached = productsCatalogCache;
    if (cached && cached.expiresAt > Date.now()) {
      return cloneProducts(cached.value);
    }
  }

  if (productsCatalogInFlight) {
    const ongoing = await productsCatalogInFlight;
    return cloneProducts(ongoing);
  }

  const PAGE_SIZE = 1000;
  const MAX_BATCHES = 20;

  const requestCatalog = async () => {
    const requestPage = async (offset: number, limit = PAGE_SIZE) =>
      getProductsCatalogPage({ offset, limit });

    const firstBatch = await requestPage(0, PAGE_SIZE);

    const allProducts = new Map<string, Product>();
    firstBatch.items.forEach((item) => {
      allProducts.set(item.id, item);
    });

    if (firstBatch.items.length === 0) {
      return [];
    }

    if (firstBatch.items.length < PAGE_SIZE) {
      return Array.from(allProducts.values()).filter((product) => product.status !== 'inativo');
    }

    const secondRecordBatch = await requestPage(PAGE_SIZE, PAGE_SIZE);

    const likelyPageOffsetMode =
      firstBatch.items.length === PAGE_SIZE && secondRecordBatch.items.length === 0;

    // In page-offset mode (backend uses page numbers not record offsets) cap at MAX_BATCHES pages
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

  const catalogPromise = requestCatalog();
  productsCatalogInFlight = catalogPromise;

  try {
    const result = await catalogPromise;
    productsCatalogCache = {
      value: cloneProducts(result),
      expiresAt: Date.now() + PRODUCTS_CATALOG_CACHE_TTL_MS
    };
    return cloneProducts(result);
  } finally {
    productsCatalogInFlight = null;
  }
};

export const getProductsCatalogPage = async ({
  page = 1,
  offset,
  limit = 100
}: GetProductsCatalogPageInput): Promise<ProductsPageResponse> => {
  const safeLimit = Math.max(1, limit);
  const safePage = Math.max(1, page);
  const safeOffset =
    typeof offset === 'number' && Number.isFinite(offset)
      ? Math.max(0, Math.trunc(offset))
      : (safePage - 1) * safeLimit;

  const cacheKey = `${safeOffset}:${safeLimit}`;
  const cached = productsPageCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cloneProductsPage(cached.value);
  }

  const inflight = productsPageInFlight.get(cacheKey);
  if (inflight) {
    const result = await inflight;
    return cloneProductsPage(result);
  }

  const pagePromise = (async (): Promise<ProductsPageResponse> => {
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

    const normalizedPage: ProductsPageResponse = {
      items: items.filter((product) => product.status !== 'inativo')
    };
    productsPageCache.set(cacheKey, {
      value: cloneProductsPage(normalizedPage),
      expiresAt: Date.now() + PRODUCTS_PAGE_CACHE_TTL_MS
    });
    return normalizedPage;
  })();

  productsPageInFlight.set(cacheKey, pagePromise);

  try {
    const result = await pagePromise;
    return cloneProductsPage(result);
  } finally {
    productsPageInFlight.delete(cacheKey);
  }
};

export const searchProducts = async ({
  search,
  limit = 10
}: SearchProductsInput): Promise<Product[]> => {
  const normalizedSearch = search.trim();
  if (!normalizedSearch) return [];

  const safeLimit = Math.max(1, Math.trunc(limit));
  const response = await requestWithProductsMiddleware({
    endpoint: SEARCH_PRODUCTS_ENDPOINT,
    body: JSON.stringify({
      limit: safeLimit,
      search: normalizedSearch
    })
  });

  const data = (await response.json().catch(() => null)) as unknown;

  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao buscar produtos.');
  }

  const items = extractProducts(data);
  return (items ?? []).filter((product) => product.status !== 'inativo');
};

export const getProductGroupsCatalog = async ({
  page = 1,
  limit = 50
}: {
  page?: number;
  limit?: number;
} = {}): Promise<ProductGroupOption[]> => {
  const MAX_PAGES = 100;
  const allGroups = new Map<number, ProductGroupOption>();
  let pagesWithoutNewGroups = 0;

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

    let hasNewGroupInPage = false;
    groups.forEach((group) => {
      if (group.isActive !== false) {
        if (!allGroups.has(group.id)) {
          hasNewGroupInPage = true;
        }
        allGroups.set(group.id, group);
      }
    });

    if (!hasNewGroupInPage) {
      pagesWithoutNewGroups += 1;
      if (pagesWithoutNewGroups >= 2) {
        break;
      }
    } else {
      pagesWithoutNewGroups = 0;
    }
  }

  return Array.from(allGroups.values());
};

export const getActiveBrandsCatalog = async ({
  force = false,
  limit = 1000,
  page = 1
}: {
  force?: boolean;
  limit?: number;
  page?: number;
} = {}): Promise<ProductBrandOption[]> => {
  if (!force) {
    const cached = activeBrandsCache;
    if (cached && cached.expiresAt > Date.now()) {
      return cloneBrands(cached.value);
    }
  }

  if (activeBrandsInFlight) {
    const ongoing = await activeBrandsInFlight;
    return cloneBrands(ongoing);
  }

  const safeLimit = Math.max(1, Math.trunc(limit));
  const safePage = Math.max(1, Math.trunc(page));

  const brandsPromise = (async () => {
    const response = await requestWithProductsMiddleware({
      endpoint: LIST_ACTIVE_BRANDS_ENDPOINT,
      body: JSON.stringify({
        p_limit: safeLimit,
        p_page: safePage
      })
    });

    const data = (await response.json().catch(() => null)) as unknown;
    const brands = extractActiveBrands(data);

    if (!response.ok || !brands) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar marcas ativas.');
    }

    const normalizedBrands = brands
      .map((brand) => ({
        ...brand,
        name: brand.name.trim()
      }))
      .filter((brand) => brand.name)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

    activeBrandsCache = {
      value: cloneBrands(normalizedBrands),
      expiresAt: Date.now() + BRANDS_CACHE_TTL_MS
    };

    return normalizedBrands;
  })();

  activeBrandsInFlight = brandsPromise;

  try {
    const result = await brandsPromise;
    return cloneBrands(result);
  } finally {
    activeBrandsInFlight = null;
  }
};

export const createProductGroup = async (
  input: CreateProductGroupInput
): Promise<number> => {
  const requestPayload = sanitizeDateLikeFields({
    name: input.name.trim(),
    description: input.description?.trim() || null,
    is_active: input.isActive ?? true
  });
  const response = await requestWithProductsMiddleware({
    endpoint: CREATE_PRODUCT_GROUP_ENDPOINT,
    body: JSON.stringify(requestPayload)
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const createdId = parseCreatedProductGroupId(data);

  if (!response.ok) {
    throw new Error(getErrorMessage(data) || 'Falha ao criar grupo de produto.');
  }

  return createdId ?? 0;
};

const persistBrand = async (
  input: CreateBrandInput | UpdateBrandInput,
  {
    duplicateMessageAllowed = false,
    fallbackErrorMessage
  }: {
    duplicateMessageAllowed?: boolean;
    fallbackErrorMessage: string;
  }
): Promise<void> => {
  const requestPayload = sanitizeDateLikeFields({
    ...(typeof (input as UpdateBrandInput).id === 'number'
      ? {
          id: (input as UpdateBrandInput).id,
          brand_id: (input as UpdateBrandInput).id,
          p_brand_id: (input as UpdateBrandInput).id
        }
      : {}),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    logo_url: input.logo_url ?? null,
    is_active: input.is_active ?? true
  });
  const isUpdate = typeof (input as UpdateBrandInput).id === 'number';
  const response = await requestWithProductsMiddleware({
    endpoint: isUpdate ? UPDATE_BRAND_ENDPOINT : CREATE_BRAND_ENDPOINT,
    body: JSON.stringify(requestPayload)
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        body?: { message?: string } | string;
        payload?: Array<{ success?: boolean; message?: string }>;
      }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;
  const bodyMessage =
    typeof data?.body === 'string'
      ? data.body
      : data?.body && typeof data.body === 'object'
        ? data.body.message
        : '';
  const apiMessage = getErrorMessage(data) || bodyMessage || '';
  const duplicateBrandAccepted = /j[aá]\s*existe.*marca|marca.*j[aá]\s*existe/i.test(apiMessage);

  if ((!response.ok || apiFailed) && !(duplicateMessageAllowed && duplicateBrandAccepted)) {
    throw new Error(apiMessage || fallbackErrorMessage);
  }

  activeBrandsCache = null;
  activeBrandsInFlight = null;
};

export const createBrand = async (input: CreateBrandInput): Promise<void> =>
  persistBrand(input, {
    duplicateMessageAllowed: true,
    fallbackErrorMessage: 'Falha ao criar marca.'
  });

export const updateBrand = async (input: UpdateBrandInput): Promise<void> => {
  if (!Number.isInteger(input.id) || input.id <= 0) {
    throw new Error('ID de marca inválido para atualização.');
  }

  await persistBrand(input, {
    fallbackErrorMessage: 'Falha ao atualizar marca.'
  });
};

export const deactivateBrand = async (id: number): Promise<void> => {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID de marca inválido para remoção.');
  }

  const requestPayload = sanitizeDateLikeFields({
    id
  });

  const response = await requestWithProductsMiddleware({
    endpoint: DEACTIVATE_BRAND_ENDPOINT,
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
    throw new Error(getErrorMessage(data) || 'Falha ao remover marca.');
  }

  activeBrandsCache = null;
  activeBrandsInFlight = null;
};

export const updateMinimumStock = async ({
  productId,
  minimumStock
}: UpdateMinimumStockInput): Promise<void> => {
  if (!Number.isInteger(productId) || productId <= 0) {
    throw new Error('ID de produto inválido para atualização de estoque mínimo.');
  }

  if (!Number.isInteger(minimumStock) || minimumStock < 0) {
    throw new Error('Estoque mínimo inválido.');
  }

  const requestPayload = sanitizeDateLikeFields({
    product_id: productId,
    minimum_stock: minimumStock
  });

  const response = await requestWithProductsMiddleware({
    endpoint: UPDATE_MINIMUM_STOCK_ENDPOINT,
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
    throw new Error(getErrorMessage(data) || 'Falha ao atualizar estoque mínimo.');
  }

  clearProductsCatalogCache();
};

export const createProduct = async (input: CreateProductInput): Promise<void> => {
  if (!Number.isFinite(input.supplier_id) || !Number.isInteger(input.supplier_id)) {
    throw new Error('Fornecedor inválido. Selecione um fornecedor existente.');
  }

  if (!Number.isFinite(input.group_id) || !Number.isInteger(input.group_id)) {
    throw new Error('Grupo inválido. Selecione um grupo existente.');
  }

  const requestPayload = sanitizeDateLikeFields({
    code: input.code.trim(),
    name: input.name.trim(),
    description: input.description ?? null,
    brand: input.brand ?? null,
    brand_id: input.brand_id ?? null,
    barcode: input.barcode ?? null,
    product_type: input.product_type ?? null,
    unit_type: input.unit_type ?? null,
    is_service: input.is_service ?? false,
    cost_price: input.cost_price,
    sale_price: input.sale_price ?? null,
    margin_percent: input.margin_percent,
    minimum_stock: input.minimum_stock ?? null,
    group_id: input.group_id,
    supplier_id: input.supplier_id,
    notes: input.notes ?? null,
    image_url: input.image_url ?? null,
    is_active: input.is_active ?? true,
    replenishment_interval_days: input.replenishment_interval_days ?? null,
    replenishment_cadence_label: input.replenishment_cadence_label ?? null,
    replenishment_reminder_lead_days: input.replenishment_reminder_lead_days ?? null,
    replenishment_is_recurring: input.replenishment_is_recurring ?? null,
    replenishment_notes: input.replenishment_notes ?? null
  });
  const response = await requestWithProductsMiddleware({
    endpoint: CREATE_PRODUCT_ENDPOINT,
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
    throw new Error(getErrorMessage(data) || 'Falha ao criar produto no catálogo.');
  }

  clearProductsCatalogCache();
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

  const requestPayload = sanitizeDateLikeFields({
    id: input.id,
    code: input.code.trim(),
    name: input.name.trim(),
    supplier_id: input.supplier_id && input.supplier_id > 0 ? input.supplier_id : null,
    group_id: input.group_id,
    cost_price: input.cost_price,
    sale_price: input.sale_price ?? null,
    margin_percent: input.margin_percent,
    description: input.description ?? null,
    brand_id: input.brand_id ?? null,
    barcode: input.barcode ?? null,
    product_type: input.product_type ?? null,
    unit_type: input.unit_type ?? null,
    is_service: input.is_service ?? false,
    minimum_stock: input.minimum_stock ?? null,
    notes: input.notes ?? null,
    image_url: input.image_url ?? null,
    is_active: input.is_active ?? true,
    replenishment_interval_days: input.replenishment_interval_days ?? null,
    replenishment_cadence_label: input.replenishment_cadence_label ?? null,
    replenishment_reminder_lead_days: input.replenishment_reminder_lead_days ?? null,
    replenishment_is_recurring: input.replenishment_is_recurring ?? null,
    replenishment_notes: input.replenishment_notes ?? null
  });
  const response = await requestWithProductsMiddleware({
    endpoint: UPDATE_PRODUCT_ENDPOINT,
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
    throw new Error(getErrorMessage(data) || 'Falha ao atualizar produto no catálogo.');
  }

  clearProductsCatalogCache();
};

export const deleteProduct = async (id: number): Promise<void> => {
  if (!Number.isFinite(id) || !Number.isInteger(id)) {
    throw new Error('ID de produto inválido para exclusão.');
  }

  const response = await requestWithProductsMiddleware({
    endpoint: DELETE_PRODUCT_ENDPOINT,
    body: JSON.stringify({ id })
  });

  const data = (await response.json().catch(() => null)) as
    | { success?: boolean; message?: string; payload?: Array<{ success?: boolean; message?: string }> }
    | null;

  const payload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || payload?.success === false;

  if (!response.ok || apiFailed) {
    throw new Error(getErrorMessage(data) || 'Falha ao excluir produto.');
  }

  clearProductsCatalogCache();
};
