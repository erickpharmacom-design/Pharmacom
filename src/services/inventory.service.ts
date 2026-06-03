import { clearProductsCatalogCache, getProductsCatalog } from '@/services/products.service';
import { StockBalance, StockMovement } from '@/types/domain';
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
  movementTypeId: number;
  quantity: number;
  unitCost: number;
  userId?: string | null;
  referenceType?: string | null;
  referenceId?: number | null;
  notes?: string | null;
  movedAt?: string | null;
}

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

const getMovementTypeFromId = (movementTypeId: number): StockMovement['type'] => {
  if (movementTypeId === 1 || movementTypeId === 3) return 'entrada';
  if (movementTypeId === 2) return 'saida';
  if (movementTypeId === 4 || movementTypeId === 5) return 'ajuste';
  return 'ajuste';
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
    );
    const userId = String(
      record.user_id ??
        record.userId ??
        record.p_user_id ??
        movementObject.user_id ??
        movementObject.userId ??
        ''
    ).trim();
    const userName = readUserName(record) || readUserName(movementObject);
    const movementTypeId = parseNumberSafe(
      movementObject.movement_type_id ?? record.movement_type_id,
      3
    );
    const type = getMovementTypeFromId(movementTypeId);
    const quantity = parseNumberSafe(movementObject.quantity ?? record.quantity, 0);
    const unitCost = parseNumberSafe(movementObject.unit_cost ?? record.unit_cost, 0);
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
      userId: userId || undefined,
      userName: userName || undefined,
      type,
      quantity,
      unitCost,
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

    if (movement.type === 'entrada') {
      movementTotals.set(productId, current + absoluteQuantity);
      return;
    }

    if (movement.type === 'saida') {
      movementTotals.set(productId, current - absoluteQuantity);
      return;
    }

    movementTotals.set(productId, current + movement.quantity);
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
  offset = 0
}: {
  force?: boolean;
  limit?: number;
  offset?: number;
} = {}): Promise<StockMovement[]> => {
  const isPaginated = offset > 0;

  if (!isPaginated) {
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
        product_id: null,
        movement_type_id: null,
        reference_type: null,
        reference_id: null,
        notes: null,
        moved_at_from: null,
        moved_at_to: null,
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

  if (isPaginated) {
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
  const normalizedMovedAt = normalizeOptionalDate(input.movedAt) ?? new Date().toISOString();
  const userId = input.userId || getCurrentUserId();
  if (!userId) {
    throw new Error('Usuário não identificado para movimentação de estoque.');
  }

  const requestPayload = sanitizeDateLikeFields({
    product_id: input.productId,
    movement_type_id: input.movementTypeId,
    quantity: input.quantity,
    unit_cost: input.unitCost,
    reference_type: input.referenceType ?? null,
    reference_id: input.referenceId ?? null,
    notes: input.notes ?? null,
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
