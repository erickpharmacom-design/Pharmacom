import { getProductsCatalog } from '@/services/products.service';
import { StockBalance, StockMovement } from '@/types/domain';
import { normalizeOptionalDate, sanitizeDateLikeFields } from '@/utils/payloadGuards';

const getEnv = (key: string) => import.meta.env[key as keyof ImportMetaEnv] as string | undefined;
const ACCESS_KEY = 'pharmacom_access_token';

const backendHost = getEnv('VITE_BACKEND_HOST') || getEnv('BACKEND_HOST');
const backendClientId = getEnv('VITE_BACKEND_CLIENT_ID') || getEnv('BACKEND_CLIENT_ID');
const backendClientSecret =
  getEnv('VITE_BACKEND_CLIENT_SECRET') ||
  getEnv('BACKEND_CLIENT_SECRET') ||
  '9ac920ca-131f-423d-948c-e401bf5e3cbd';
const websiteBackendHost = backendHost ? `${backendHost.replace(/\/$/, '')}/website` : '';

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
const STOCK_MOVEMENTS_CACHE_TTL_MS = 5000;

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
  referenceType?: string | null;
  referenceId?: number | null;
  notes?: string | null;
  movedAt?: string | null;
}

const getAccessToken = () => {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(ACCESS_KEY) || '';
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

const requestWithInventoryMiddleware = async ({
  endpoint,
  body
}: {
  endpoint: string;
  body: BodyInit;
}) => {
  if (!backendClientId) {
    throw new Error('ConfiguraÃ§Ã£o ausente: defina VITE_BACKEND_CLIENT_ID no .env');
  }

  const accessToken = getAccessToken();

  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId,
      client_secrect: backendClientSecret,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    body
  });
};

const parseNumberSafe = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const getMovementTypeFromId = (movementTypeId: number): StockMovement['type'] => {
  if (movementTypeId === 1) return 'entrada';
  if (movementTypeId === 2) return 'saida';
  if (movementTypeId === 3) return 'ajuste';
  return 'ajuste';
};

const extractStockMovements = (data: unknown): StockMovement[] | null => {
  const mapRecordToMovement = (
    record: Record<string, unknown>,
    index: number
  ): StockMovement | null => {
    const id = String(record.id ?? `mov-${index + 1}`);
    const productId = String(record.product_id ?? record.productId ?? '');
    const movementTypeId = parseNumberSafe(record.movement_type_id, 3);
    const type = getMovementTypeFromId(movementTypeId);
    const quantity = parseNumberSafe(record.quantity, 0);
    const unitCost = parseNumberSafe(record.unit_cost, 0);
    const createdAt =
      (typeof record.moved_at === 'string' ? record.moved_at : '') ||
      (typeof record.created_at === 'string' ? record.created_at : '') ||
      new Date().toISOString();
    const note =
      (typeof record.notes === 'string' ? record.notes : '') ||
      (typeof record.note === 'string' ? record.note : '') ||
      '';

    return {
      id,
      productId,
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
  const catalogProducts = await getProductsCatalog();
  return catalogProducts.map((product) => ({
    productId: product.id,
    quantity: product.stock,
    minThreshold: product.minimumStock ?? 0,
    warehouse: 'Principal'
  }));
};

export const getStockMovements = async ({
  force = false
}: {
  force?: boolean;
} = {}): Promise<StockMovement[]> => {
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

  const movementsPromise = (async () => {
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
        limit: 50,
        offset: 0
      })
    });

    const data = (await response.json().catch(() => null)) as unknown;
    const movements = extractStockMovements(data);

    if (!response.ok || !movements) {
      throw new Error(getErrorMessage(data) || 'Falha ao listar movimentaÃ§Ãµes de estoque.');
    }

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
): Promise<void> => {
  const normalizedMovedAt = normalizeOptionalDate(input.movedAt) ?? new Date().toISOString();
  const requestPayload = sanitizeDateLikeFields({
    product_id: input.productId,
    movement_type_id: input.movementTypeId,
    quantity: input.quantity,
    unit_cost: input.unitCost,
    reference_type: input.referenceType ?? null,
    reference_id: input.referenceId ?? null,
    notes: input.notes ?? null,
    moved_at: normalizedMovedAt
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

  if (!response.ok || apiFailed) {
    throw new Error(getErrorMessage(data) || 'Falha ao criar movimentaÃ§Ã£o de estoque.');
  }

  clearStockMovementsCache();
};

