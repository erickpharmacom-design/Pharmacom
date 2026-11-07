import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Pencil } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SearchInput from '@/components/ui/SearchInput';
import RefreshButton from '@/components/ui/RefreshButton';
import Button from '@/components/ui/Button';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE, GLASS_DIVIDER, GLASS_INPUT, MODAL_BG } from '@/styles/glass';
import { Product, StockBalance, StockMovement } from '@/types/domain';
import { getCurrentUserId, getCurrentUserName, getAccessToken } from '@/lib/api';
import {
  createStockMovement,
  getStockMovements,
  INVENTORY_MOVEMENT_TYPES,
  MANUAL_STOCK_ADJUSTMENT_REFERENCES,
  STOCK_MOVEMENTS_PAGE_SIZE
} from '@/services/inventory.service';
import { getProductsCatalog, searchProducts, updateMinimumStock } from '@/services/products.service';
import { getOrderSellers } from '@/services/orders.service';
import { getSellersReport } from '@/services/sellers-report.service';
import InventoryInsights from '@/pages/inventory/InventoryInsights';
import ReplenishmentPanel from '@/pages/inventory/ReplenishmentPanel';

const parseSafeNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const getProductCost = (product: Product) =>
  Number.isFinite(product.costPrice) ? Number(product.costPrice) : product.price * (1 - product.margin);

const getLatestKnownMovementCost = (movements: StockMovement[], productId: string) =>
  movements.reduce<{ cost: number; timestamp: number } | null>((latest, movement) => {
    if (String(movement.productId) !== productId || !Number.isFinite(movement.unitCost) || movement.unitCost <= 0) {
      return latest;
    }
    const timestamp = new Date(movement.createdAt).getTime();
    return !latest || timestamp > latest.timestamp ? { cost: movement.unitCost, timestamp } : latest;
  }, null)?.cost ?? 0;

const getMovementResponsibleKey = (
  movement: Pick<StockMovement, 'productId' | 'movementTypeId' | 'quantity' | 'createdAt'>
) => `${movement.productId}:${movement.movementTypeId}:${movement.quantity}:${new Date(movement.createdAt).getTime()}`;

type PendingAdjustment = {
  nextQuantity: number;
  movementQuantity: number;
};

const INVENTORY_REFRESH_INTERVAL_MS = 30000;
const INVENTORY_MIN_REFRESH_GAP_MS = 5000;
const INVENTORY_SEARCH_LIMIT = 50;
const INVENTORY_HISTORY_PAGE_SIZE = STOCK_MOVEMENTS_PAGE_SIZE;
const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isReadableUserName = (value?: string | null) => {
  const normalized = value?.trim() || '';
  return Boolean(normalized && !USER_ID_PATTERN.test(normalized));
};

const toDateInputValue = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getInitialHistoryPeriod = () => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  return { from: toDateInputValue(from), to: toDateInputValue(to) };
};

const normalizeSearchText = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const getTextDistance = (left: string, right: string) => {
  if (left === right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;

  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  const current = Array(right.length + 1).fill(0) as number[];

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    current[0] = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + substitutionCost
      );
    }
    for (let index = 0; index <= right.length; index += 1) {
      previous[index] = current[index];
    }
  }

  return previous[right.length];
};

const getProductSearchScore = (product: Product | undefined, rawSearch: string, fallbackId: string) => {
  const searchText = normalizeSearchText(rawSearch);
  if (!searchText) return 1;

  const fields = [
    product?.name,
    product?.code,
    product?.brand,
    fallbackId
  ].map((field) => normalizeSearchText(field ?? ''));
  let bestScore = 0;

  fields.forEach((field) => {
    if (!field) return;
    if (field === searchText) bestScore = Math.max(bestScore, 140);
    if (field.startsWith(searchText)) {
      bestScore = Math.max(bestScore, 120 - Math.min(field.length - searchText.length, 30));
    }
    if (field.includes(searchText)) {
      bestScore = Math.max(bestScore, 100 - Math.min(field.indexOf(searchText), 30));
    }

    const words = field.split(/\s+/).filter(Boolean);
    if (words.some((word) => word.startsWith(searchText))) bestScore = Math.max(bestScore, 95);
    const closestWordDistance = Math.min(
      ...words.map((word) => getTextDistance(word.slice(0, Math.max(searchText.length, 1)), searchText))
    );
    const toleratedDistance = searchText.length <= 4 ? 1 : 2;
    if (Number.isFinite(closestWordDistance) && closestWordDistance <= toleratedDistance) {
      bestScore = Math.max(bestScore, 80 - closestWordDistance * 10);
    }
  });

  return bestScore;
};

const PAGE_DESCRIPTION = 'Entradas, saídas e saldo atual de cada produto, com rastreabilidade.';

const FIELD_CLS = `h-11 w-full px-3.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;

// Desktop: colunas sob um cabeçalho discreto. Celular: nome à esquerda, saldo à direita.
const BALANCE_GRID = 'md:grid md:grid-cols-[minmax(0,1fr)_8rem_5rem_9.5rem_2.25rem] md:items-center md:gap-6';

// Mesma leitura de nível de estoque da tela de Produtos: azul ok, âmbar no/abaixo do mínimo, vermelho zerado.
type BalanceTone = 'out' | 'low' | 'ok';

const balanceTone = (balance: StockBalance): BalanceTone => {
  if (balance.quantity <= 0) return 'out';
  if (balance.minThreshold > 0 && balance.quantity <= balance.minThreshold) return 'low';
  return 'ok';
};

const TONE_STATUS: Record<BalanceTone, { label: string; text: string; dot: string; bar: string; value: string }> = {
  out: { label: 'Sem estoque', text: 'text-danger', dot: 'bg-danger', bar: 'bg-danger', value: 'text-danger' },
  low: { label: 'Crítico', text: 'text-warn', dot: 'bg-warn', bar: 'bg-warn', value: 'text-warn' },
  ok: { label: 'Ok', text: 'text-text-secondary', dot: 'bg-primary', bar: 'bg-primary', value: 'text-text-primary' }
};

// A barra enche até 2× o mínimo; sem mínimo definido, só o número.
const BalanceLevel = ({
  balance,
  tone,
  align = 'left'
}: {
  balance: StockBalance;
  tone: BalanceTone;
  align?: 'left' | 'right';
}) => {
  const fill = balance.minThreshold > 0 ? Math.min(1, balance.quantity / (balance.minThreshold * 2)) : null;
  return (
    <div className={clsx('flex min-w-0 flex-col gap-1.5', align === 'right' ? 'items-end' : 'items-start')}>
      <span className={clsx('text-[15px] font-medium tabular-nums md:text-sm', TONE_STATUS[tone].value)}>
        {balance.quantity.toLocaleString('pt-BR')}
        <span className="sr-only"> em estoque, {TONE_STATUS[tone].label}</span>
      </span>
      {fill !== null ? (
        <span className="h-[3px] w-16 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
          <span
            className={clsx('block h-full rounded-full', TONE_STATUS[tone].bar)}
            style={{ width: `${Math.max(fill, balance.quantity > 0 ? 0.06 : 0) * 100}%` }}
          />
        </span>
      ) : null}
    </div>
  );
};

const InventoryPage = () => {
  const initialHistoryPeriod = useMemo(getInitialHistoryPeriod, []);
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshingData, setRefreshingData] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [selectedBalance, setSelectedBalance] = useState<StockBalance | null>(null);
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('1');
  const [pendingAdjustment, setPendingAdjustment] = useState<PendingAdjustment | null>(null);
  const [applyingAdjustment, setApplyingAdjustment] = useState(false);
  const [adjustmentError, setAdjustmentError] = useState<string | null>(null);
  const [minimumStockInput, setMinimumStockInput] = useState('0');
  const [savingMinimumStock, setSavingMinimumStock] = useState(false);
  const [minimumStockMessage, setMinimumStockMessage] = useState<string | null>(null);
  const [balanceSearch, setBalanceSearch] = useState('');
  const deferredBalanceSearch = useDeferredValue(balanceSearch);
  const [searchedProducts, setSearchedProducts] = useState<Product[] | null>(null);
  const [searchingProducts, setSearchingProducts] = useState(false);
  const [balanceSearchError, setBalanceSearchError] = useState<string | null>(null);
  const [historyDateFrom, setHistoryDateFrom] = useState(initialHistoryPeriod.from);
  const [historyDateTo, setHistoryDateTo] = useState(initialHistoryPeriod.to);
  const [historyFiltering, setHistoryFiltering] = useState(false);
  const [responsibleNames, setResponsibleNames] = useState<string[]>([]);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const [hasMoreMovements, setHasMoreMovements] = useState(true);
  const movementsNextOffsetRef = useRef(INVENTORY_HISTORY_PAGE_SIZE);
  const movementIdsRef = useRef<Set<string>>(new Set());
  const loadingMoreMovementsRef = useRef(false);
  const loadingRef = useRef(false);
  const inventoryRequestIdRef = useRef(0);
  const lastInventoryLoadAtRef = useRef(0);
  const minimumStockOverridesRef = useRef<Map<string, number>>(new Map());
  const userNameByIdRef = useRef<Map<string, string>>(new Map());
  const responsibleByOrderIdRef = useRef<Map<number, { userId?: string; userName: string }>>(new Map());
  const responsibleNamesRangeRef = useRef('');
  const balanceSearchRequestIdRef = useRef(0);
  const movementResponsibleOverridesRef = useRef<Map<string, { userId?: string; userName?: string }>>(
    new Map()
  );

  const loadInventoryData = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    if (loadingRef.current) return;
    if (!force) {
      const now = Date.now();
      if (now - lastInventoryLoadAtRef.current < INVENTORY_MIN_REFRESH_GAP_MS) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    }

    const requestId = inventoryRequestIdRef.current + 1;
    inventoryRequestIdRef.current = requestId;
    loadingRef.current = true;
    lastInventoryLoadAtRef.current = Date.now();
    setRefreshingData(true);
    setInventoryError(null);
    try {
      const responsibleNamesRange = `${historyDateFrom}:${historyDateTo}`;
      const shouldLoadResponsibleNames = responsibleNamesRangeRef.current !== responsibleNamesRange;
      const [productsResponse, movementsResponse, orderSellers, sellersReport] = await Promise.all([
        getProductsCatalog({ force }),
        getStockMovements({
          force,
          limit: INVENTORY_HISTORY_PAGE_SIZE,
          startDate: historyDateFrom,
          endDate: historyDateTo
        }),
        shouldLoadResponsibleNames
          ? getOrderSellers({ startDate: historyDateFrom, endDate: historyDateTo }).catch(() => null)
          : Promise.resolve(null),
        shouldLoadResponsibleNames
          ? getSellersReport({ startDate: historyDateFrom, endDate: historyDateTo }).catch(() => null)
          : Promise.resolve(null)
      ]);
      if (inventoryRequestIdRef.current !== requestId) return;
      if (orderSellers || sellersReport) responsibleNamesRangeRef.current = responsibleNamesRange;
      const namesByKey = new Map<string, string>();
      if (orderSellers) {
        orderSellers.forEach((seller) => {
          if (!isReadableUserName(seller.name)) return;
          const userName = seller.name!.trim();
          namesByKey.set(normalizeSearchText(userName), userName);
          if (seller.id) {
            userNameByIdRef.current.set(seller.id, userName);
          }
          responsibleByOrderIdRef.current.set(seller.orderId, {
            userId: seller.id || undefined,
            userName
          });
        });
      }
      if (sellersReport) {
        sellersReport.sellers.forEach((seller) => {
          if (!isReadableUserName(seller.sellerName)) return;
          const userName = seller.sellerName.trim();
          namesByKey.set(normalizeSearchText(userName), userName);
          if (seller.sellerId) userNameByIdRef.current.set(seller.sellerId, userName);
        });
      }
      const currentUserId = getCurrentUserId();
      const currentUserName = getCurrentUserName();
      if (currentUserId && isReadableUserName(currentUserName)) {
        const userName = currentUserName.trim();
        userNameByIdRef.current.set(currentUserId, userName);
        namesByKey.set(normalizeSearchText(userName), userName);
      }
      if (shouldLoadResponsibleNames) {
        setResponsibleNames(
          [...namesByKey.values()].sort((left, right) => left.localeCompare(right, 'pt-BR'))
        );
      }
      const minimumStockOverrides = minimumStockOverridesRef.current;
      setCatalogProducts(
        productsResponse.map((product) => {
          const overriddenMinimumStock = minimumStockOverrides.get(String(product.id));
          return overriddenMinimumStock == null
            ? product
            : { ...product, minimumStock: overriddenMinimumStock };
        })
      );
      const movementResponsibleOverrides = movementResponsibleOverridesRef.current;
      const normalizedMovements = movementsResponse.map((movement) => {
        if (isReadableUserName(movement.userName)) return movement;
        if (movement.userId) {
          const userName = userNameByIdRef.current.get(movement.userId);
          if (userName) return { ...movement, userName };
        }
        if (movement.referenceId && movement.referenceType?.toLowerCase().includes('sale_order')) {
          const orderResponsible = responsibleByOrderIdRef.current.get(movement.referenceId);
          if (orderResponsible) return { ...movement, ...orderResponsible };
        }
        const responsible = movementResponsibleOverrides.get(getMovementResponsibleKey(movement));
        return responsible ? { ...movement, ...responsible } : movement;
      });
      movementIdsRef.current = new Set(normalizedMovements.map((movement) => String(movement.id)));
      setMovements(normalizedMovements);
      movementsNextOffsetRef.current = INVENTORY_HISTORY_PAGE_SIZE;
      setHasMoreMovements(movementsResponse.length >= INVENTORY_HISTORY_PAGE_SIZE);
      return true;
    } catch (error) {
      if (inventoryRequestIdRef.current !== requestId) return;
      setInventoryError(
        error instanceof Error
          ? error.message
          : 'Não foi possível carregar os dados de estoque.'
      );
      return false;
    } finally {
      if (inventoryRequestIdRef.current !== requestId) return;
      loadingRef.current = false;
      setRefreshingData(false);
      setHistoryFiltering(false);
      setPageLoading(false);
    }
  }, [historyDateFrom, historyDateTo]);

  const refreshInventoryData = useCallback(async () => {
    const updated = await loadInventoryData({ force: true });
    if (updated) {
      toast.success('Estoque atualizado', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } else {
      toast.error('Não foi possível atualizar', {
        description: 'Tente novamente em alguns instantes.'
      });
    }
  }, [loadInventoryData]);

  const loadMoreMovements = useCallback(async () => {
    if (loadingMoreMovementsRef.current || !hasMoreMovements) return;
    loadingMoreMovementsRef.current = true;
    setLoadingMoreMovements(true);
    try {
      const offset = movementsNextOffsetRef.current;
      const page = await getStockMovements({
        offset,
        limit: INVENTORY_HISTORY_PAGE_SIZE,
        startDate: historyDateFrom,
        endDate: historyDateTo
      });
      if (page.length === 0) {
        setHasMoreMovements(false);
        return;
      }
      const movementResponsibleOverrides = movementResponsibleOverridesRef.current;
      const normalized = page.map((movement) => {
        if (isReadableUserName(movement.userName)) return movement;
        if (movement.userId) {
          const userName = userNameByIdRef.current.get(movement.userId);
          if (userName) return { ...movement, userName };
        }
        if (movement.referenceId && movement.referenceType?.toLowerCase().includes('sale_order')) {
          const orderResponsible = responsibleByOrderIdRef.current.get(movement.referenceId);
          if (orderResponsible) return { ...movement, ...orderResponsible };
        }
        const responsible = movementResponsibleOverrides.get(getMovementResponsibleKey(movement));
        return responsible ? { ...movement, ...responsible } : movement;
      });
      const fresh = normalized.filter((movement) => !movementIdsRef.current.has(String(movement.id)));
      if (fresh.length === 0) {
        setHasMoreMovements(false);
        return;
      }
      fresh.forEach((movement) => movementIdsRef.current.add(String(movement.id)));
      setMovements((current) => [...current, ...fresh]);
      movementsNextOffsetRef.current = offset + INVENTORY_HISTORY_PAGE_SIZE;
      setHasMoreMovements(page.length >= INVENTORY_HISTORY_PAGE_SIZE);
    } catch {
      // silently ignore load-more errors
    } finally {
      loadingMoreMovementsRef.current = false;
      setLoadingMoreMovements(false);
    }
  }, [hasMoreMovements, historyDateFrom, historyDateTo]);

  useEffect(() => {
    void loadInventoryData({ force: true });
  }, [loadInventoryData]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (!getAccessToken()) return;
      void loadInventoryData();
    }, INVENTORY_REFRESH_INTERVAL_MS);

    const onFocus = () => {
      if (!getAccessToken()) return;
      void loadInventoryData({ force: true });
    };

    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadInventoryData]);

  useEffect(() => {
    const searchText = balanceSearch.trim();
    balanceSearchRequestIdRef.current += 1;
    const currentRequestId = balanceSearchRequestIdRef.current;

    if (!searchText) {
      setSearchedProducts(null);
      setBalanceSearchError(null);
      setSearchingProducts(false);
      return;
    }

    setBalanceSearchError(null);
    setSearchingProducts(true);

    const timeoutId = window.setTimeout(() => {
      void (async () => {
        try {
          const productsResponse = await searchProducts({
            search: searchText,
            limit: INVENTORY_SEARCH_LIMIT
          });
          if (balanceSearchRequestIdRef.current !== currentRequestId) return;

          const minimumStockOverrides = minimumStockOverridesRef.current;
          const normalizedProducts = productsResponse.map((product) => {
            const overriddenMinimumStock = minimumStockOverrides.get(String(product.id));
            return overriddenMinimumStock == null
              ? product
              : { ...product, minimumStock: overriddenMinimumStock };
          });
          setSearchedProducts(normalizedProducts);
          if (normalizedProducts.length > 0) {
            setCatalogProducts((current) => {
              const byId = new Map(current.map((product) => [String(product.id), product]));
              normalizedProducts.forEach((product) => byId.set(String(product.id), product));
              return Array.from(byId.values());
            });
          }
        } catch {
          if (balanceSearchRequestIdRef.current !== currentRequestId) return;
          setSearchedProducts(null);
          setBalanceSearchError('Busca remota indisponível. Exibindo correspondências locais.');
        } finally {
          if (balanceSearchRequestIdRef.current === currentRequestId) {
            setSearchingProducts(false);
          }
        }
      })();
    }, 650);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [balanceSearch]);

  const balances = useMemo<StockBalance[]>(() =>
    catalogProducts.map((product) => ({
      productId: String(product.id).trim(),
      quantity: Math.max(0, parseSafeNumber(product.stock, 0)),
      minThreshold: Math.max(0, parseSafeNumber(product.minimumStock, 0)),
      warehouse: 'Principal'
    })),
  [catalogProducts]);

  const productMap = useMemo(
    () => Object.fromEntries(catalogProducts.map((product) => [product.id, product])),
    [catalogProducts]
  );
  const filteredBalances = useMemo(() => {
    const query = deferredBalanceSearch.trim();
    if (!query) return balances;

    if (searchedProducts) {
      const remoteProductOrder = new Map(
        searchedProducts.map((product, index) => [String(product.id), index])
      );

      return balances
        .filter((balance) => remoteProductOrder.has(String(balance.productId)))
        .sort(
          (left, right) =>
            (remoteProductOrder.get(String(left.productId)) ?? 0) -
            (remoteProductOrder.get(String(right.productId)) ?? 0)
        );
    }

    return balances
      .map((balance) => {
        const product = productMap[balance.productId];
        const localScore = getProductSearchScore(product, query, String(balance.productId));
        return { balance, score: localScore };
      })
      .filter((item) => item.score > 0)
      .sort((left, right) => {
        const leftName = productMap[left.balance.productId]?.name || left.balance.productId;
        const rightName = productMap[right.balance.productId]?.name || right.balance.productId;
        return right.score - left.score || leftName.localeCompare(rightName, 'pt-BR');
      })
      .map((item) => item.balance);
  }, [deferredBalanceSearch, balances, productMap, searchedProducts]);

  const sortedMovements = useMemo(
    () =>
      [...movements].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [movements]
  );

  const resolveResponsibleName = useCallback((movement: StockMovement) => {
    const currentUserId = getCurrentUserId();
    const currentUserName = getCurrentUserName();
    if (isReadableUserName(movement.userName)) return movement.userName!.trim();
    if (movement.userId) {
      const mappedUserName = userNameByIdRef.current.get(movement.userId);
      if (mappedUserName) return mappedUserName;
    }
    if (movement.userId && movement.userId === currentUserId && isReadableUserName(currentUserName)) {
      return currentUserName.trim();
    }
    return 'Não identificado';
  }, []);

  const handleHistoryDateRangeChange = useCallback((from: string, to: string) => {
    if (!from || !to) return;
    const nextFrom = from <= to ? from : to;
    const nextTo = from <= to ? to : from;
    if (nextFrom === historyDateFrom && nextTo === historyDateTo) return;

    setHistoryFiltering(true);
    setHistoryDateFrom(nextFrom);
    setHistoryDateTo(nextTo);
  }, [historyDateFrom, historyDateTo]);

  const critical = balances.filter(
    (stock) => stock.minThreshold > 0 && stock.quantity <= stock.minThreshold
  );
  const openStockEditor = (balance: StockBalance) => {
    setSelectedBalance(balance);
    setAdjustmentQuantity(String(balance.quantity));
    setMinimumStockInput(String(Math.max(0, balance.minThreshold)));
    setMinimumStockMessage(null);
    setPendingAdjustment(null);
    setAdjustmentError(null);
  };

  const closeStockEditor = () => {
    setSelectedBalance(null);
    setAdjustmentQuantity('');
    setMinimumStockInput('0');
    setMinimumStockMessage(null);
    setPendingAdjustment(null);
    setAdjustmentError(null);
  };

  const saveMinimumStock = async () => {
    if (!selectedBalance || savingMinimumStock) return;

    const product = productMap[selectedBalance.productId];
    if (!product) {
      setMinimumStockMessage('Produto não encontrado no catálogo.');
      return;
    }

    const minimumStock = Number(minimumStockInput);
    if (!Number.isFinite(minimumStock) || minimumStock < 0) {
      setMinimumStockMessage('Informe um estoque mínimo válido.');
      return;
    }

    const productId = Number(product.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      setMinimumStockMessage('Produto sem ID válido para atualização.');
      return;
    }

    try {
      setSavingMinimumStock(true);
      setMinimumStockMessage(null);
      const nextMinimumStock = Math.floor(minimumStock);
      await updateMinimumStock({
        productId,
        minimumStock: nextMinimumStock
      });
      minimumStockOverridesRef.current.set(String(product.id), nextMinimumStock);
      setCatalogProducts((current) =>
        current.map((item) =>
          String(item.id) === String(product.id) ? { ...item, minimumStock: nextMinimumStock } : item
        )
      );
      setSelectedBalance((current) =>
        current ? { ...current, minThreshold: nextMinimumStock } : current
      );
      setMinimumStockMessage('Estoque mínimo salvo.');
      void loadInventoryData({ force: true });
    } catch (error) {
      setMinimumStockMessage(
        error instanceof Error ? error.message : 'Não foi possível salvar o estoque mínimo.'
      );
    } finally {
      setSavingMinimumStock(false);
    }
  };

  const reviewStockAdjustment = () => {
    if (!selectedBalance) return;
    const parsedQuantity = Number(adjustmentQuantity);
    if (!Number.isFinite(parsedQuantity) || parsedQuantity < 0) return;
    const nextQuantity = Math.max(0, parsedQuantity);
    const movementQuantity = nextQuantity - selectedBalance.quantity;
    setAdjustmentError(null);
    setPendingAdjustment({ nextQuantity, movementQuantity });
  };

  const handleSave = () => {
    if (!selectedBalance) return;
    const parsedBalance = Number(adjustmentQuantity);
    const balanceChanged = Number.isFinite(parsedBalance) && parsedBalance >= 0 && parsedBalance !== selectedBalance.quantity;
    if (balanceChanged) {
      reviewStockAdjustment();
    } else {
      void saveMinimumStock();
    }
  };

  const applyStockAdjustment = async () => {
    if (!selectedBalance || !pendingAdjustment || applyingAdjustment) return;
    const productId = Number(selectedBalance.productId);
    if (!Number.isInteger(productId) || productId <= 0) {
      setAdjustmentError('Produto inválido para movimentação.');
      return;
    }

    const movementTypeId = pendingAdjustment.movementQuantity >= 0 ? 4 : 5;
    const movementType = INVENTORY_MOVEMENT_TYPES[movementTypeId];

    const product = productMap[selectedBalance.productId];
    const catalogUnitCost = product ? getProductCost(product) : 0;
    const historicalUnitCost = getLatestKnownMovementCost(movements, selectedBalance.productId);
    const unitCost = Math.max(0, catalogUnitCost > 0 ? catalogUnitCost : historicalUnitCost);
    const movedAt = new Date().toISOString();
    const currentUserId = getCurrentUserId();
    const currentUserName = getCurrentUserName();
    if (currentUserId && currentUserName) {
      userNameByIdRef.current.set(currentUserId, currentUserName);
    }

    try {
      setApplyingAdjustment(true);
      setInventoryError(null);
      setAdjustmentError(null);
      const createdMovement = await createStockMovement({
        productId,
        movementTypeId,
        quantity: pendingAdjustment.movementQuantity,
        unitCost,
        referenceType: MANUAL_STOCK_ADJUSTMENT_REFERENCES[movementTypeId],
        notes: `${movementType.name}: saldo ${selectedBalance.quantity} → ${pendingAdjustment.nextQuantity}`,
        movedAt,
        userId: currentUserId
      });
      const createdUserId = createdMovement?.userId || currentUserId || undefined;
      const createdUserName = isReadableUserName(createdMovement?.userName)
        ? createdMovement!.userName
        : currentUserName || undefined;
      if (createdUserId && isReadableUserName(createdUserName)) {
        userNameByIdRef.current.set(createdUserId, createdUserName!.trim());
      }
      const optimisticMovement: StockMovement = {
        id: createdMovement?.id || `local-${Date.now()}`,
        productId: createdMovement?.productId || selectedBalance.productId,
        productCode: createdMovement?.productCode || product?.code,
        productName: createdMovement?.productName || product?.name,
        userId: createdUserId,
        userName: createdUserName,
        movementTypeId: createdMovement?.movementTypeId || movementType.id,
        type: createdMovement?.type || movementType.code,
        movementTypeName: createdMovement?.movementTypeName || movementType.name,
        operation: createdMovement?.operation || movementType.operation,
        quantity: createdMovement?.quantity ?? pendingAdjustment.movementQuantity,
        unitCost: createdMovement?.unitCost ?? unitCost,
        createdAt: createdMovement?.createdAt || movedAt,
        note: createdMovement?.note || movementType.name
      };
      movementResponsibleOverridesRef.current.set(getMovementResponsibleKey(optimisticMovement), {
        userId: optimisticMovement.userId,
        userName: optimisticMovement.userName
      });
      movementIdsRef.current.add(String(optimisticMovement.id));
      setMovements((current) => [optimisticMovement, ...current]);

      const stockDelta = pendingAdjustment.movementQuantity;
      setCatalogProducts((current) =>
        current.map((item) =>
          String(item.id) === String(productId)
            ? { ...item, stock: Math.max(0, (item.stock ?? 0) + stockDelta) }
            : item
        )
      );

      const parsedMin = Number(minimumStockInput);
      const nextMin = Math.floor(parsedMin);
      if (Number.isFinite(parsedMin) && parsedMin >= 0 && nextMin !== selectedBalance.minThreshold) {
        try {
          await updateMinimumStock({ productId, minimumStock: nextMin });
          minimumStockOverridesRef.current.set(String(productId), nextMin);
          setCatalogProducts((current) =>
            current.map((item) =>
              String(item.id) === String(productId) ? { ...item, minimumStock: nextMin } : item
            )
          );
        } catch {
          // stock movement succeeded; ignore min stock failure silently
        }
      }

      void loadInventoryData({ force: true });
      closeStockEditor();
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : 'Não foi possível criar movimentação de estoque.';
      if (/sucesso|realizada/i.test(errorMessage)) {
        await loadInventoryData({ force: true });
        closeStockEditor();
      } else {
        setAdjustmentError(errorMessage);
      }
    } finally {
      setApplyingAdjustment(false);
    }
  };

  if (pageLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Estoque" description={PAGE_DESCRIPTION} />
        <div className="space-y-2" aria-busy="true" aria-label="Carregando estoque">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className={`flex items-center justify-between gap-3 px-4 py-4 ${GLASS_CARD}`}>
              <span className="flex flex-1 flex-col gap-2">
                <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
                <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
              </span>
              <span className="h-3.5 w-12 animate-pulse rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="space-y-6">
        <PageHeader title="Estoque" description={PAGE_DESCRIPTION} />
        {inventoryError ? (
          <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            {inventoryError}
          </p>
        ) : null}
      </div>

      <InventoryInsights
        movements={sortedMovements}
        balances={balances}
        productMap={productMap}
        responsibleNames={responsibleNames}
        dateFrom={historyDateFrom}
        dateTo={historyDateTo}
        refreshing={refreshingData}
        filtering={historyFiltering}
        hasMoreMovements={hasMoreMovements}
        loadingMoreMovements={loadingMoreMovements}
        onDateRangeChange={handleHistoryDateRangeChange}
        onRefresh={() => {
          void refreshInventoryData();
        }}
        onLoadMore={loadMoreMovements}
        resolveResponsibleName={resolveResponsibleName}
      />

      <ReplenishmentPanel />

      <section className="min-w-0 space-y-4" aria-labelledby="inventory-balances-title">
        <div className="min-w-0">
          <h2 id="inventory-balances-title" className="text-[15px] font-semibold text-text-primary">
            Saldo atual por produto
          </h2>
          <p className="mt-0.5 text-[13px] text-text-secondary">Posição atual do catálogo e ponto de reposição.</p>
        </div>

        <div className="space-y-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1 sm:flex-none">
              <SearchInput
                placeholder="Buscar produto por nome ou código"
                value={balanceSearch}
                onChange={(event) => setBalanceSearch(event.target.value)}
              />
            </div>
            <RefreshButton
              loading={refreshingData}
              onClick={() => {
                void refreshInventoryData();
              }}
              label="Atualizar estoque"
            />
          </div>
          <p className="text-[13px] text-text-secondary" aria-live="polite">
            {searchingProducts ? (
              'Buscando produtos…'
            ) : (
              <>
                <span className="tabular-nums">{filteredBalances.length}</span>{' '}
                {filteredBalances.length === 1 ? 'produto' : 'produtos'}
                <span className="text-text-muted" aria-hidden="true"> · </span>
                <span className={clsx('tabular-nums', critical.length > 0 && 'text-warn')}>
                  {critical.length} {critical.length === 1 ? 'crítico' : 'críticos'}
                </span>
              </>
            )}
          </p>
          {balanceSearchError ? (
            <p className="rounded-lg bg-warn/10 px-3 py-2 text-sm text-warn">{balanceSearchError}</p>
          ) : null}
        </div>

        {filteredBalances.length === 0 ? (
          <p className={`py-12 text-center text-sm text-text-secondary ${GLASS_CARD}`}>
            Nenhum produto encontrado para esta busca. Tente outro nome ou código.
          </p>
        ) : (
          <div className={clsx('min-w-0 transition-opacity', refreshingData && 'opacity-60')} aria-busy={refreshingData}>
            <div className={clsx('hidden px-4 pb-2.5 text-[12.5px] text-text-secondary', BALANCE_GRID)} role="presentation">
              <span>Produto</span>
              <span>Estoque</span>
              <span className="text-right">Mínimo</span>
              <span>Situação</span>
              <span />
            </div>
            <ul className="space-y-2">
              {filteredBalances.map((row) => {
                const product = productMap[row.productId];
                const name = product?.name || row.productId;
                const tone = balanceTone(row);
                return (
                  <li
                    key={row.productId}
                    onClick={() => openStockEditor(row)}
                    className={clsx(
                      'flex cursor-pointer items-center gap-3 px-4 py-3.5',
                      GLASS_CARD_INTERACTIVE,
                      BALANCE_GRID
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium text-text-primary">{name}</p>
                      <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[13px] text-text-secondary">
                        {product?.brand ? <span className="truncate">{product.brand}</span> : null}
                        {product?.code ? <span className="shrink-0 tabular-nums text-text-muted">{product.code}</span> : null}
                      </p>
                    </div>

                    {/* Celular: saldo e situação à direita. */}
                    <div className="flex shrink-0 flex-col items-end gap-1 md:hidden">
                      <BalanceLevel balance={row} tone={tone} align="right" />
                      <span className="text-[12.5px] tabular-nums text-text-muted">
                        {tone !== 'ok' ? <span className={TONE_STATUS[tone].text}>{TONE_STATUS[tone].label} · </span> : null}
                        {row.minThreshold > 0 ? `mín. ${row.minThreshold}` : 'sem mínimo'}
                      </span>
                    </div>

                    <div className="hidden md:block">
                      <BalanceLevel balance={row} tone={tone} />
                    </div>
                    <span className="hidden text-right text-sm tabular-nums text-text-secondary md:block">
                      {row.minThreshold > 0 ? row.minThreshold : '—'}
                    </span>
                    <span className={clsx('hidden items-center gap-1.5 text-[13px] md:inline-flex', TONE_STATUS[tone].text)}>
                      <span className={clsx('h-1.5 w-1.5 rounded-full', TONE_STATUS[tone].dot)} aria-hidden="true" />
                      {TONE_STATUS[tone].label}
                    </span>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openStockEditor(row);
                        }}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
                        aria-label={`Editar estoque de ${name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <SideDrawer
        open={Boolean(selectedBalance)}
        onClose={closeStockEditor}
        panelClassName={MODAL_BG}
        title={selectedBalance ? productMap[selectedBalance.productId]?.name || selectedBalance.productId : undefined}
      >
        {selectedBalance ? (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="inventory-balance-input" className="text-[13px] text-text-secondary">
                Saldo atual
              </label>
              <input
                id="inventory-balance-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={adjustmentQuantity}
                onChange={(event) => setAdjustmentQuantity(event.target.value.replace(/\D/g, ''))}
                className={clsx(FIELD_CLS, 'tabular-nums')}
              />
              <p className="text-[12.5px] text-text-muted">Alterar o saldo registra uma movimentação de ajuste.</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="inventory-minimum-stock" className="text-[13px] text-text-secondary">
                Estoque mínimo
              </label>
              <input
                id="inventory-minimum-stock"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={minimumStockInput}
                onChange={(event) => {
                  setMinimumStockInput(event.target.value.replace(/\D/g, ''));
                  setMinimumStockMessage(null);
                }}
                className={clsx(FIELD_CLS, 'tabular-nums')}
              />
              {minimumStockMessage ? (
                <p
                  className={clsx(
                    'text-[13px]',
                    minimumStockMessage.toLowerCase().includes('salvo') ? 'text-ok' : 'text-danger'
                  )}
                >
                  {minimumStockMessage}
                </p>
              ) : null}
            </div>

            <Button
              variant="primary"
              onClick={handleSave}
              disabled={savingMinimumStock || applyingAdjustment}
              className="w-full"
            >
              {savingMinimumStock ? <><ButtonSpinner />Salvando…</> : 'Salvar estoque'}
            </Button>
          </div>
        ) : null}
      </SideDrawer>

      <ModalShell
        open={Boolean(selectedBalance && pendingAdjustment)}
        onClose={() => {
          setPendingAdjustment(null);
          setAdjustmentError(null);
        }}
        title="Confirmar movimentação"
        panelClassName={`w-[min(520px,94vw)] ${MODAL_BG}`}
      >
        {selectedBalance && pendingAdjustment ? (
          <div className="space-y-5">
            <p className="text-sm text-text-secondary">
              Saldo de <strong className="font-semibold tabular-nums text-text-primary">{selectedBalance.quantity}</strong> para{' '}
              <strong
                className={clsx(
                  'font-semibold tabular-nums',
                  pendingAdjustment.movementQuantity > 0 ? 'text-ok' : 'text-danger'
                )}
              >
                {pendingAdjustment.nextQuantity}
              </strong>{' '}
              un ({pendingAdjustment.movementQuantity > 0 ? `+${pendingAdjustment.movementQuantity}` : pendingAdjustment.movementQuantity} un)
            </p>

            <dl className={`flex items-baseline justify-between gap-4 border-t ${GLASS_DIVIDER} pt-4 text-sm`}>
              <dt className="text-text-secondary">Tipo</dt>
              <dd className="text-right text-text-primary">
                {INVENTORY_MOVEMENT_TYPES[pendingAdjustment.movementQuantity >= 0 ? 4 : 5].name}
              </dd>
            </dl>

            {adjustmentError ? (
              <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                {adjustmentError}
              </p>
            ) : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="ghost"
                onClick={() => {
                  setPendingAdjustment(null);
                  setAdjustmentError(null);
                }}
                disabled={applyingAdjustment}
              >
                Cancelar
              </Button>
              <Button variant="primary" onClick={() => void applyStockAdjustment()} disabled={applyingAdjustment}>
                {applyingAdjustment ? <><ButtonSpinner />Salvando…</> : 'Confirmar ajuste'}
              </Button>
            </div>
          </div>
        ) : null}
      </ModalShell>
    </div>
  );
};

export default InventoryPage;
