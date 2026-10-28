import { clearProductsCatalogCache, getProductsCatalog } from '@/services/products.service';
import {
  InventoryMovementOperation,
  InventoryMovementType,
  InventoryMovementTypeId,
  StockBalance,
  StockMovement
} from '@/types/domain';
import { normalizeOptionalDate, sanitizeDateLikeFields } from '@/utils/payloadGuards';
import {
  backendClientId,
  websiteBackendHost,
  operationsWebsiteHost,
  usesOwnOperationsApi,
  getAccessToken,
  getCurrentUserId,
  getErrorMessage,
  notifyUnauthorized,
  parseNumberSafe,
  fetchWithAuth
} from '@/lib/api';

const getEnv = (key: string) => import.meta.env[key as keyof ImportMetaEnv] as string | undefined;
const backendClientSecret =
  getEnv('VITE_BACKEND_CLIENT_SECRET') || getEnv('BACKEND_CLIENT_SECRET') || '';

const DEFAULT_GET_STOCK_MOVEMENTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/inventory/get_stock_movements';
const GET_STOCK_MOVEMENTS_CLIENT_ID = 'b61ec48c-9577-44c2-ac0a-a7f008384769';
const GET_STOCK_MOVEMENTS_CLIENT_SECRECT = '9ac920ca-131f-423d-948c-e401bf5e3cbd';
const DEFAULT_CREATE_STOCK_MOVEMENT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/inventory/create_stock_movement';
const CREATE_STOCK_MOVEMENT_ENDPOINT = usesOwnOperationsApi
  ? `${operationsWebsiteHost}/inventory/create_stock_movement`
  : websiteBackendHost
    ? `${websiteBackendHost}/inventory/create_stock_movement`
    : DEFAULT_CREATE_STOCK_MOVEMENT_ENDPOINT;

const STOCK_MOVEMENTS_CACHE_TTL_MS = 120_000;

let stockMovementsCache: { key: string; value: StockMovement[]; expiresAt: number } | null = null;
let stockMovementsInFlight: { key: string; promise: Promise<StockMovement[]> } | null = null;

const cloneStockMovements = (movements: StockMovement[]) =>
  movements.map((movement) => ({ ...movement }));

const clearStockMovementsCache = () => {
  stockMovementsCache = null;
  stockMovementsInFlight = null;
};

export interface CreateStockMovementInput {
  productId: number;
  movementTypeId: InventoryMovementTypeId;
  quantity: number;
  unitCost: number;
  userId?: string | null;
  referenceType?: string | null;
  referenceId?: number | null;
  notes?: string | null;
  movedAt?: string | null;
}

type InventoryMovementTypeDefinition = {
  id: InventoryMovementTypeId;
  code: InventoryMovementType;
  name: string;
  operation: InventoryMovementOperation;
};

export const INVENTORY_MOVEMENT_TYPES: Record<InventoryMovementTypeId, InventoryMovementTypeDefinition> = {
  1: { id: 1, code: 'purchase', name: 'Compra', operation: 'in' },
  2: { id: 2, code: 'sale', name: 'Venda', operation: 'out' },
  3: { id: 3, code: 'purchase_new', name: 'Compra Nova', operation: 'in' },
  4: { id: 4, code: 'adjustment_in', name: 'Ajuste de Estoque (Entrada)', operation: 'in' },
  5: { id: 5, code: 'adjustment_out', name: 'Ajuste de Estoque (Saída)', operation: 'out' },
  6: { id: 6, code: 'partner_payment', name: 'Pagamento de Parceiro', operation: 'out' }
};

export const MANUAL_STOCK_ADJUSTMENT_REFERENCES = {
  4: 'manual_adjustment_in',
  5: 'manual_adjustment_out'
} as const;

export const getInventoryMovementType = (movementTypeId: number) =>
  INVENTORY_MOVEMENT_TYPES[movementTypeId as InventoryMovementTypeId] ?? INVENTORY_MOVEMENT_TYPES[4];

const isSaleOrderReference = (referenceType?: string | null) => {
  const normalized = referenceType?.trim().toLowerCase().replace(/[-\s]+/g, '_') || '';
  return normalized === 'sale_order' || normalized === 'sales_order';
};

const getInventoryMovementTypeFromRecord = (
  movementObject: Record<string, unknown>,
  record: Record<string, unknown>
) => {
  const rawId = movementObject.movement_type_id ??
    (movementObject !== record ? movementObject.id : undefined) ??
    record.movement_type_id;
  const parsedId = Number(rawId);
  if (Number.isInteger(parsedId) && INVENTORY_MOVEMENT_TYPES[parsedId as InventoryMovementTypeId]) {
    return INVENTORY_MOVEMENT_TYPES[parsedId as InventoryMovementTypeId];
  }

  const code = readString(movementObject, ['movement_type_code', 'type_code', 'code']) ||
    readString(record, ['movement_type_code', 'type_code']);
  return Object.values(INVENTORY_MOVEMENT_TYPES).find((item) => item.code === code) ??
    INVENTORY_MOVEMENT_TYPES[4];
};

const requestWithInventoryMiddleware = async ({
  endpoint,
  body
}: {
  endpoint: string;
  body: BodyInit;
}) => {
  if (!backendClientId) {
    throw new Error('Configuração ausente: defina VITE_BACKEND_CLIENT_ID no .env');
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
      // O backend próprio não usa client_secret (e o CORS dele não aceita esse header).
      ...(backendClientSecret && !usesOwnOperationsApi ? { client_secret: backendClientSecret } : {}),
      Authorization: `Bearer ${accessToken}`
    },
    body
  });

  if (response.status === 401) {
    notifyUnauthorized();
    clearStockMovementsCache();
    throw new Error('Sessão encerrada. Faça login novamente.');
  }

  return response;
};

const readString = (record: Record<string, unknown>, keys: string[]): string => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
};

const readUserName = (record: Record<string, unknown>): string => {
  const direct = readString(record, [
    'user_name',
    'userName',
    'user_full_name',
    'full_name',
    'display_name',
    'created_by_name',
    'responsible_name',
    'responsible_user_name',
    'responsible',
    'responsavel',
    'user_email',
    'email'
  ]);
  if (direct) return direct;

  const nestedKeys = ['user', 'profile', 'responsible', 'responsible_user', 'created_by'];
  for (const key of nestedKeys) {
    const value = record[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nested: string = readUserName(value as Record<string, unknown>);
      if (nested) return nested;
    }
  }

  return '';
};

export const extractStockMovements = (data: unknown, depth = 0): StockMovement[] | null => {
  if (depth > 8) return null;

  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed) return null;
    try {
      return extractStockMovements(JSON.parse(trimmed) as unknown, depth + 1);
    } catch {
      return null;
    }
  }

  const mapRecordToMovement = (
    record: Record<string, unknown>,
    index: number
  ): StockMovement | null => {
    const movementObject =
      record.movement && typeof record.movement === 'object'
        ? (record.movement as Record<string, unknown>)
        : record.stock_movement && typeof record.stock_movement === 'object'
          ? (record.stock_movement as Record<string, unknown>)
          : record.stockMovement && typeof record.stockMovement === 'object'
            ? (record.stockMovement as Record<string, unknown>)
            : record;
    const productObject =
      record.product && typeof record.product === 'object' && !Array.isArray(record.product)
        ? (record.product as Record<string, unknown>)
        : record.stock_product && typeof record.stock_product === 'object' && !Array.isArray(record.stock_product)
          ? (record.stock_product as Record<string, unknown>)
          : null;

    const productId = String(
      movementObject.product_id ??
        movementObject.productId ??
        record.product_id ??
        record.productId ??
        productObject?.id ??
        productObject?.product_id ??
        ''
    ).trim();
    if (!productId) return null;
    const id = String(
      record.id ??
        record.movement_id ??
        record.stock_movement_id ??
        (movementObject === record ? movementObject.id : undefined) ??
        `${productId}-${record.moved_at ?? record.created_at ?? index + 1}`
    );
    const userId = String(
      record.user_id ??
        record.userId ??
        record.p_user_id ??
        record.responsible_id ??
        movementObject.user_id ??
        movementObject.userId ??
        ''
    ).trim();
    const userName = readUserName(record) || readUserName(movementObject);
    const movementType = getInventoryMovementTypeFromRecord(movementObject, record);
    const quantity = parseNumberSafe(movementObject.quantity ?? record.quantity, 0);
    const unitCost = parseNumberSafe(movementObject.unit_cost ?? record.unit_cost, 0);
    const productCode =
      readString(movementObject, ['product_code', 'productCode']) ||
      readString(record, ['product_code', 'productCode']) ||
      (productObject ? readString(productObject, ['sku', 'code', 'product_code', 'productCode']) : '');
    const productName =
      readString(movementObject, ['product_name', 'productName']) ||
      readString(record, ['product_name', 'productName']) ||
      (productObject ? readString(productObject, ['name', 'product_name', 'productName']) : '');
    const movementTypeName =
      readString(movementObject, ['movement_type_name', 'movementTypeName', 'name']) ||
      readString(record, ['movement_type_name', 'movementTypeName']) ||
      movementType.name;
    const referenceType =
      readString(movementObject, ['reference_type', 'referenceType']) ||
      readString(record, ['reference_type', 'referenceType']);
    const parsedReferenceId = parseNumberSafe(
      movementObject.reference_id ?? movementObject.referenceId ?? record.reference_id ?? record.referenceId,
      0
    );
    const createdAt =
      (typeof movementObject.moved_at === 'string' ? movementObject.moved_at : '') ||
      (typeof movementObject.created_at === 'string' ? movementObject.created_at : '') ||
      (typeof record.moved_at === 'string' ? record.moved_at : '') ||
      (typeof record.created_at === 'string' ? record.created_at : '') ||
      new Date().toISOString();
    const note =
      (typeof movementObject.notes === 'string' ? movementObject.notes : '') ||
      (typeof movementObject.note === 'string' ? movementObject.note : '') ||
      (typeof record.notes === 'string' ? record.notes : '') ||
      (typeof record.note === 'string' ? record.note : '') ||
      (typeof record.observation === 'string' ? record.observation : '') ||
      '';

    return {
      id,
      productId,
      productCode: productCode || undefined,
      productName: productName || undefined,
      userId: userId || undefined,
      userName: userName || undefined,
      movementTypeId: movementType.id,
      type: movementType.code,
      movementTypeName,
      operation: movementType.operation,
      quantity,
      unitCost,
      referenceType: referenceType || undefined,
      referenceId: parsedReferenceId > 0 ? parsedReferenceId : undefined,
      createdAt,
      note
    };
  };

  if (Array.isArray(data)) {
    if (data.length === 0) return [];

    const directMovements = data
      .map((item, index) => {
        if (!item || typeof item !== 'object') return null;
        return mapRecordToMovement(item as Record<string, unknown>, index);
      })
      .filter((item): item is StockMovement => Boolean(item));
    if (directMovements.length > 0) return directMovements;

    const nestedMovements: StockMovement[] = [];
    for (const item of data) {
      const nested = extractStockMovements(item, depth + 1);
      if (nested?.length) nestedMovements.push(...nested);
    }
    return nestedMovements.length > 0 ? nestedMovements : null;
  }

  if (!data || typeof data !== 'object') return null;
  const source = data as Record<string, unknown>;
  const singleMovement = mapRecordToMovement(source, 0);
  if (singleMovement) return [singleMovement];

  const preferredKeys = [
    'data',
    'body',
    'payload',
    'return',
    'items',
    'movements',
    'stock_movements',
    'records',
    'results',
    'get_stock_movements'
  ];
  let emptyResult: StockMovement[] | null = null;

  for (const key of preferredKeys) {
    if (!(key in source)) continue;
    const nested = extractStockMovements(source[key], depth + 1);
    if (nested?.length) return nested;
    if (nested) emptyResult = nested;
  }

  for (const [key, value] of Object.entries(source)) {
    if (preferredKeys.includes(key) || value == null || typeof value === 'boolean' || typeof value === 'number') {
      continue;
    }
    const nested = extractStockMovements(value, depth + 1);
    if (nested?.length) return nested;
    if (nested) emptyResult = nested;
  }

  return emptyResult;
};

export const getStockBalances = async (): Promise<StockBalance[]> => {
  const [catalogProducts, stockMovements] = await Promise.all([
    getProductsCatalog(),
    getStockMovements()
  ]);
  const movementTotals = new Map<string, number>();

  stockMovements.forEach((movement) => {
    const productId = String(movement.productId).trim();
    const current = movementTotals.get(productId) ?? 0;
    const absoluteQuantity = Math.abs(movement.quantity);

    if (movement.operation === 'in') {
      movementTotals.set(productId, current + absoluteQuantity);
      return;
    }

    if (movement.operation === 'out') {
      movementTotals.set(productId, current - absoluteQuantity);
      return;
    }
  });

  return catalogProducts.map((product) => ({
    productId: product.id,
    quantity: Math.max(0, movementTotals.get(String(product.id).trim()) ?? 0),
    minThreshold: product.minimumStock ?? 0,
    warehouse: 'Principal'
  }));
};

export const STOCK_MOVEMENTS_PAGE_SIZE = 50;

export const getStockMovements = async ({
  force = false,
  limit = STOCK_MOVEMENTS_PAGE_SIZE,
  offset = 0,
  productId = null,
  movementTypeId = null,
  referenceType = null,
  referenceId = null,
  startDate = null,
  endDate = null
}: {
  force?: boolean;
  limit?: number;
  offset?: number;
  productId?: number | null;
  movementTypeId?: InventoryMovementTypeId | null;
  referenceType?: string | null;
  referenceId?: number | null;
  startDate?: string | null;
  endDate?: string | null;
} = {}): Promise<StockMovement[]> => {
  const periodKey = `${startDate ?? ''}:${endDate ?? ''}`;

  const fetchPeriod = async () => {
    const body = JSON.stringify({ start_date: startDate, end_date: endDate });
    const response = usesOwnOperationsApi
      ? await fetchWithAuth(`${operationsWebsiteHost}/inventory/get_stock_movements`, {
          method: 'POST',
          headers: {
            client_id: backendClientId ?? '',
            Authorization: `Bearer ${getAccessToken()}`,
            'Content-Type': 'application/json'
          },
          body
        })
      : await fetch(DEFAULT_GET_STOCK_MOVEMENTS_ENDPOINT, {
          method: 'POST',
          headers: {
            client_id: GET_STOCK_MOVEMENTS_CLIENT_ID,
            client_secrect: GET_STOCK_MOVEMENTS_CLIENT_SECRECT,
            'Content-Type': 'application/json'
          },
          body
        });

    const data = (await response.json().catch(() => null)) as unknown;
    const responseObject =
      data && typeof data === 'object' && !Array.isArray(data)
        ? (data as Record<string, unknown>)
        : null;
    const movementRows = Array.isArray(responseObject?.movements)
      ? responseObject.movements
      : data;
    const movements = extractStockMovements(movementRows);

    if (!movements || (!response.ok && movements.length === 0)) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar movimentações de estoque.');
    }

    return movements;
  };

  let periodMovements: StockMovement[];
  const cached = stockMovementsCache;
  if (stockMovementsInFlight?.key === periodKey) {
    periodMovements = await stockMovementsInFlight.promise;
  } else if (!force && cached?.key === periodKey && cached.expiresAt > Date.now()) {
    periodMovements = cached.value;
  } else {
    const movementsPromise = fetchPeriod();
    stockMovementsInFlight = { key: periodKey, promise: movementsPromise };
    try {
      periodMovements = await movementsPromise;
      stockMovementsCache = {
        key: periodKey,
        value: cloneStockMovements(periodMovements),
        expiresAt: Date.now() + STOCK_MOVEMENTS_CACHE_TTL_MS
      };
    } finally {
      if (stockMovementsInFlight?.promise === movementsPromise) {
        stockMovementsInFlight = null;
      }
    }
  }

  const filteredMovements = periodMovements.filter((movement) => {
    if (productId != null && String(movement.productId) !== String(productId)) return false;
    if (movementTypeId != null && movement.movementTypeId !== movementTypeId) return false;
    if (referenceType != null && movement.referenceType !== referenceType) return false;
    if (referenceId != null && movement.referenceId !== referenceId) return false;
    return true;
  });

  return cloneStockMovements(filteredMovements.slice(offset, offset + limit));
};

export const createStockMovement = async (
  input: CreateStockMovementInput
): Promise<StockMovement | null> => {
  if (!Number.isInteger(input.productId) || input.productId <= 0) {
    throw new Error('Produto inválido para movimentação de estoque.');
  }
  const referenceType = input.referenceType?.trim() || null;
  const movementTypeId: InventoryMovementTypeId = isSaleOrderReference(referenceType)
    ? 2
    : input.movementTypeId;
  const movementType = INVENTORY_MOVEMENT_TYPES[movementTypeId];
  if (!movementType) {
    throw new Error('Tipo de movimentação de estoque inválido.');
  }
  if (!Number.isFinite(input.quantity) || input.quantity === 0) {
    throw new Error('Quantidade inválida para movimentação de estoque.');
  }
  if (
    (movementType.operation === 'in' && input.quantity < 0) ||
    (movementType.operation === 'out' && input.quantity > 0)
  ) {
    throw new Error(`O sinal da quantidade não corresponde ao tipo ${movementType.name}.`);
  }
  if (!Number.isFinite(input.unitCost) || input.unitCost < 0) {
    throw new Error('Informe um custo unitário válido para movimentar o estoque.');
  }
  if (
    input.referenceId != null &&
    (!Number.isInteger(input.referenceId) || input.referenceId <= 0)
  ) {
    throw new Error('Referência inválida para movimentação de estoque.');
  }
  if (input.referenceId != null && !referenceType) {
    throw new Error('Informe o tipo da referência vinculada à movimentação.');
  }

  const normalizedMovedAt = normalizeOptionalDate(input.movedAt) ?? new Date().toISOString();
  const userId = input.userId || getCurrentUserId();
  if (!userId) {
    throw new Error('Usuário não identificado para movimentação de estoque.');
  }

  const requestPayload = sanitizeDateLikeFields({
    product_id: input.productId,
    movement_type_id: movementTypeId,
    quantity: input.quantity,
    unit_cost: input.unitCost,
    reference_type: referenceType,
    reference_id: input.referenceId ?? null,
    notes: input.notes?.trim() || null,
    moved_at: normalizedMovedAt,
    user_id: userId
  });

  const response = await requestWithInventoryMiddleware({
    endpoint: CREATE_STOCK_MOVEMENT_ENDPOINT,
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
  const body =
    data && typeof data === 'object' && 'body' in data
      ? (data as { body?: unknown }).body
      : null;
  const bodyMessage =
    typeof body === 'string'
      ? body
      : body && typeof body === 'object' && 'message' in body
        ? String((body as { message?: unknown }).message ?? '')
        : '';
  const apiMessage = getErrorMessage(data) || data?.message || payload?.message || bodyMessage || '';
  const responseText = JSON.stringify(data ?? {});
  const apiSucceeded =
    response.ok &&
    (data?.success === true ||
      payload?.success === true ||
      /sucesso|realizada/i.test(apiMessage) ||
      /sucesso|realizada/i.test(responseText));

  if ((!response.ok || apiFailed) && !apiSucceeded) {
    throw new Error(apiMessage || 'Falha ao criar movimentação de estoque.');
  }

  clearStockMovementsCache();
  clearProductsCatalogCache();
  const createdMovement = extractStockMovements(data);
  return createdMovement?.[0] ?? null;
};
