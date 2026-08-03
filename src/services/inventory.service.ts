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
const GET_STOCK_MOVEMENTS_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/inventory/get_stock_movements`
  : DEFAULT_GET_STOCK_MOVEMENTS_ENDPOINT;
const DEFAULT_CREATE_STOCK_MOVEMENT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/inventory/create_stock_movement';
const CREATE_STOCK_MOVEMENT_ENDPOINT = websiteBackendHost
  ? `${websiteBackendHost}/inventory/create_stock_movement`
  : DEFAULT_CREATE_STOCK_MOVEMENT_ENDPOINT;

const STOCK_MOVEMENTS_CACHE_TTL_MS = 120_000;

let stockMovementsCache: { value: StockMovement[]; expiresAt: number } | null = null;
let stockMovementsInFlight: Promise<StockMovement[]> | null = null;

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
  5: { id: 5, code: 'adjustment_out', name: 'Ajuste de Estoque (Saída)', operation: 'out' }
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
  const rawId = movementObject.movement_type_id ?? record.movement_type_id;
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
      ...(backendClientSecret ? { client_secret: backendClientSecret } : {}),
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

const extractStockMovements = (data: unknown): StockMovement[] | null => {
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

    const id = String(movementObject.id ?? record.id ?? `mov-${index + 1}`);
    const productId = String(
      movementObject.product_id ?? movementObject.productId ?? record.product_id ?? record.productId ?? ''
    ).trim();
    if (!productId) return null;
    const userId = String(
      record.user_id ??
        record.userId ??
        record.p_user_id ??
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
      readString(record, ['product_code', 'productCode']);
    const productName =
      readString(movementObject, ['product_name', 'productName']) ||
      readString(record, ['product_name', 'productName']);
    const movementTypeName =
      readString(movementObject, ['movement_type_name', 'movementTypeName']) ||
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
    return data
      .map((item, index) => {
        if (!item || typeof item !== 'object') return null;
        return mapRecordToMovement(item as Record<string, unknown>, index);
      })
      .filter((item): item is StockMovement => Boolean(item));
  }

  if (!data || typeof data !== 'object') return null;
  const source = data as Record<string, unknown>;
  const plainData = source.data;
  if (Array.isArray(plainData)) return extractStockMovements(plainData);
  const body = source.body;
  if (Array.isArray(body)) return extractStockMovements(body);
  const payload = source.payload;
  if (Array.isArray(payload)) return extractStockMovements(payload);
  const returned = source.return;
  if (Array.isArray(returned)) return extractStockMovements(returned);
  if (returned && typeof returned === 'object') {
    const returnedObject = returned as Record<string, unknown>;
    if (Array.isArray(returnedObject.items)) return extractStockMovements(returnedObject.items);
    if (Array.isArray(returnedObject.movements))
      return extractStockMovements(returnedObject.movements);
  }

  return null;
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
  movedAtFrom = null,
  movedAtTo = null
}: {
  force?: boolean;
  limit?: number;
  offset?: number;
  productId?: number | null;
  movementTypeId?: InventoryMovementTypeId | null;
  referenceType?: string | null;
  referenceId?: number | null;
  movedAtFrom?: string | null;
  movedAtTo?: string | null;
} = {}): Promise<StockMovement[]> => {
  const usesDefaultQuery =
    offset === 0 &&
    limit === STOCK_MOVEMENTS_PAGE_SIZE &&
    productId == null &&
    movementTypeId == null &&
    referenceType == null &&
    referenceId == null &&
    movedAtFrom == null &&
    movedAtTo == null;

  if (usesDefaultQuery) {
    if (!force) {
      const cached = stockMovementsCache;
      if (cached && cached.expiresAt > Date.now()) {
        return cloneStockMovements(cached.value);
      }
    }

    if (stockMovementsInFlight) {
      const ongoing = await stockMovementsInFlight;
      return cloneStockMovements(ongoing);
    }
  }

  const fetchPage = async () => {
    const response = await requestWithInventoryMiddleware({
      endpoint: GET_STOCK_MOVEMENTS_ENDPOINT,
      body: JSON.stringify({
        id: null,
        product_id: productId,
        movement_type_id: movementTypeId,
        reference_type: referenceType,
        reference_id: referenceId,
        notes: null,
        moved_at_from: movedAtFrom,
        moved_at_to: movedAtTo,
        limit,
        offset
      })
    });

    const data = (await response.json().catch(() => null)) as unknown;
    const movements = extractStockMovements(data);

    if (!response.ok || !movements) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar movimentações de estoque.');
    }

    return movements;
  };

  if (!usesDefaultQuery) {
    return fetchPage();
  }

  const movementsPromise = (async () => {
    const movements = await fetchPage();
    stockMovementsCache = {
      value: cloneStockMovements(movements),
      expiresAt: Date.now() + STOCK_MOVEMENTS_CACHE_TTL_MS
    };
    return movements;
  })();

  stockMovementsInFlight = movementsPromise;

  try {
    const result = await movementsPromise;
    return cloneStockMovements(result);
  } finally {
    stockMovementsInFlight = null;
  }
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
