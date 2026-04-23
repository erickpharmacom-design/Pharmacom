import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pencil } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatCard from '@/components/ui/StatCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import SearchInput from '@/components/ui/SearchInput';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { Product, StockBalance, StockMovement } from '@/types/domain';
import { formatCurrency, formatShortDate } from '@/utils/format';
import {
  createStockMovement,
  getStockMovements
} from '@/services/inventory.service';
import { getProductsCatalog } from '@/services/products.service';

const movementReasonLabels: Record<StockMovement['type'], string> = {
  entrada: 'Entrada de estoque',
  saida: 'Saída de estoque',
  ajuste: 'Ajuste de estoque'
};
const getProductCost = (product: Product) =>
  Number.isFinite(product.costPrice) ? Number(product.costPrice) : product.price * (1 - product.margin);

const parseSafeNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const resolveSignedMovementQuantity = (movement: StockMovement) => {
  const absoluteQuantity = Math.abs(parseSafeNumber(movement.quantity, 0));
  if (movement.type === 'entrada') return absoluteQuantity;
  if (movement.type === 'saida') return -absoluteQuantity;
  return parseSafeNumber(movement.quantity, 0);
};

const formatSignedQuantity = (value: number) => (value > 0 ? `+${value}` : `${value}`);

type PendingAdjustment = {
  movementType: StockMovement['type'];
  nextQuantity: number;
  movementQuantity: number;
  reasonLabel: string;
};

type AdjustmentAction = 'add' | 'remove';
const INVENTORY_REFRESH_INTERVAL_MS = 30000;
const INVENTORY_MIN_REFRESH_GAP_MS = 5000;

const InventoryPage = () => {
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshingData, setRefreshingData] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [selectedBalance, setSelectedBalance] = useState<StockBalance | null>(null);
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('1');
  const [adjustmentReason, setAdjustmentReason] = useState<StockMovement['type']>('entrada');
  const [pendingAdjustment, setPendingAdjustment] = useState<PendingAdjustment | null>(null);
  const [applyingAdjustment, setApplyingAdjustment] = useState(false);
  const [balanceSearch, setBalanceSearch] = useState('');
  const loadingRef = useRef(false);
  const lastInventoryLoadAtRef = useRef(0);

  const loadInventoryData = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    if (loadingRef.current) return;
    if (!force) {
      const now = Date.now();
      if (now - lastInventoryLoadAtRef.current < INVENTORY_MIN_REFRESH_GAP_MS) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    }

    loadingRef.current = true;
    lastInventoryLoadAtRef.current = Date.now();
    setRefreshingData(true);
    setInventoryError(null);
    try {
      const [productsResponse, movementsResponse] = await Promise.all([
        getProductsCatalog({ force }),
        getStockMovements({ force })
      ]);
      setCatalogProducts(productsResponse);
      setMovements(movementsResponse);
    } catch (error) {
      setInventoryError(
        error instanceof Error
          ? error.message
          : 'Não foi possível carregar os dados de estoque.'
      );
    } finally {
      loadingRef.current = false;
      setRefreshingData(false);
      setPageLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventoryData({ force: true });
  }, [loadInventoryData]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadInventoryData();
    }, INVENTORY_REFRESH_INTERVAL_MS);

    const onFocus = () => {
      void loadInventoryData({ force: true });
    };

    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadInventoryData]);

  const balances = useMemo<StockBalance[]>(() => {
    const movementTotals = new Map<string, number>();

    for (const movement of movements) {
      const movementProductId = String(movement.productId).trim();
      const current = movementTotals.get(movementProductId) ?? 0;
      const absoluteQuantity = Math.abs(movement.quantity);

      if (movement.type === 'entrada') {
        movementTotals.set(movementProductId, current + absoluteQuantity);
        continue;
      }
      if (movement.type === 'saida') {
        movementTotals.set(movementProductId, current - absoluteQuantity);
        continue;
      }
      movementTotals.set(movementProductId, current + movement.quantity);
    }

    return catalogProducts.map((product) => {
      const productId = String(product.id).trim();
      const movementQuantity = movementTotals.get(productId);
      const stockFromProducts = Math.max(0, parseSafeNumber(product.stock, 0));
      const resolvedFromMovements = movementQuantity != null ? Math.max(0, movementQuantity) : null;
      const quantity =
        stockFromProducts > 0
          ? stockFromProducts
          : resolvedFromMovements != null
            ? resolvedFromMovements
            : 0;

      return {
        productId,
        quantity,
        minThreshold: Math.max(0, parseSafeNumber(product.minimumStock, 0)),
        warehouse: 'Principal'
      };
    });
  }, [catalogProducts, movements]);

  const productMap = useMemo(
    () => Object.fromEntries(catalogProducts.map((product) => [product.id, product])),
    [catalogProducts]
  );
  const filteredBalances = useMemo(() => {
    const query = balanceSearch.trim().toLowerCase();
    if (!query) return balances;

    return balances.filter((balance) => {
      const product = productMap[balance.productId];
      const name = (product?.name || '').toLowerCase();
      const code = (product?.code || '').toLowerCase();
      const id = String(balance.productId).toLowerCase();
      return name.includes(query) || code.includes(query) || id.includes(query);
    });
  }, [balanceSearch, balances, productMap]);
  const recentMovements = useMemo(
    () =>
      [...movements]
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
        .slice(0, 10),
    [movements]
  );

  const critical = balances.filter((stock) => stock.quantity < stock.minThreshold);
  const estimatedValue = balances.reduce((acc, balance) => {
    const product = productMap[balance.productId];
    if (!product) return acc;
    return acc + balance.quantity * getProductCost(product);
  }, 0);
  const openStockEditor = (balance: StockBalance) => {
    setSelectedBalance(balance);
    setAdjustmentQuantity('1');
    setAdjustmentReason('entrada');
    setPendingAdjustment(null);
  };

  const closeStockEditor = () => {
    setSelectedBalance(null);
    setAdjustmentQuantity('1');
    setAdjustmentReason('entrada');
    setPendingAdjustment(null);
  };

  const reviewStockAdjustment = (adjustmentAction?: AdjustmentAction) => {
    if (!selectedBalance) return;

    const parsedQuantity = Number(adjustmentQuantity);
    const isValidQuantity = Number.isFinite(parsedQuantity) && parsedQuantity > 0;
    if (!isValidQuantity) return;

    let nextQuantity = selectedBalance.quantity;
    let movementQuantity = parsedQuantity;
    let movementType: StockMovement['type'] = adjustmentReason;

    if (adjustmentReason === 'entrada') {
      nextQuantity = selectedBalance.quantity + parsedQuantity;
    } else if (adjustmentReason === 'saida') {
      nextQuantity = Math.max(0, selectedBalance.quantity - parsedQuantity);
      movementQuantity = selectedBalance.quantity - nextQuantity;
    } else {
      movementType = 'ajuste';
      if (adjustmentAction === 'remove') {
        nextQuantity = Math.max(0, selectedBalance.quantity - parsedQuantity);
        movementQuantity = -(selectedBalance.quantity - nextQuantity);
      } else {
        nextQuantity = selectedBalance.quantity + parsedQuantity;
        movementQuantity = parsedQuantity;
      }
    }

    setPendingAdjustment({
      movementType,
      nextQuantity,
      movementQuantity,
      reasonLabel: movementReasonLabels[adjustmentReason]
    });
  };

  const applyStockAdjustment = async () => {
    if (!selectedBalance || !pendingAdjustment || applyingAdjustment) return;
    const productId = Number(selectedBalance.productId);
    if (!Number.isInteger(productId)) {
      setInventoryError('Produto inválido para movimentação.');
      return;
    }

    const movementTypeId =
      pendingAdjustment.movementType === 'entrada'
        ? 1
        : pendingAdjustment.movementType === 'saida'
          ? 2
          : 3;

    const product = productMap[selectedBalance.productId];

    try {
      setApplyingAdjustment(true);
      await createStockMovement({
        productId,
        movementTypeId,
        quantity: pendingAdjustment.movementQuantity,
        unitCost: product ? product.price * (1 - product.margin) : 0,
        notes: pendingAdjustment.reasonLabel,
        movedAt: new Date().toISOString()
      });
      await loadInventoryData({ force: true });
      closeStockEditor();
    } catch (error) {
      setInventoryError(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar movimentação de estoque.'
      );
    } finally {
      setApplyingAdjustment(false);
    }
  };

  if (pageLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Estoque"
          description="Controle de inventário com visão executiva"
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando estoque..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estoque"
        description="Controle de inventário com visão executiva"
      />
      {inventoryError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {inventoryError}
        </div>
      ) : null}
      {refreshingData ? (
        <div className="text-xs text-text-secondary">Atualizando dados do estoque...</div>
      ) : null}

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <StatCard label="Valor em preço de custo" value={formatCurrency(estimatedValue)} />
        <StatCard label="Itens críticos" value={critical.length} helper="Abaixo do mínimo" tone="alert" />
      </div>

      <SectionCard title="Saldo atual" subtitle="Visão por item">
        <div className="mb-3 flex flex-wrap gap-2">
          <span className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-text-secondary">
            Produtos: <strong className="text-white">{filteredBalances.length}</strong>
          </span>
          <span className="rounded-full border border-rose-400/25 bg-rose-500/10 px-3 py-1 text-xs text-rose-200">
            Críticos: <strong>{critical.length}</strong>
          </span>
        </div>
        <div className="mb-3">
          <SearchInput
            placeholder="Buscar produto por nome ou código"
            value={balanceSearch}
            onChange={(event) => setBalanceSearch(event.target.value)}
          />
        </div>
        <DataTable
          data={filteredBalances}
          stickyHeader
          maxBodyHeight="min(58vh, 34rem)"
          columns={[
            {
              key: 'productId',
              header: 'Produto',
              render: (row) => productMap[row.productId]?.name || row.productId
            },
            { key: 'quantity', header: 'Quantidade', align: 'right' },
            { key: 'minThreshold', header: 'Mínimo', align: 'right' },
            {
              key: 'status',
              header: 'Saúde',
              render: (row) => {
                const healthy = row.quantity >= row.minThreshold;
                return (
                  <StatusBadge
                    label={healthy ? 'Ok' : 'Crítico'}
                    tone={healthy ? 'success' : 'warning'}
                    subtle
                  />
                );
              }
            },
            {
              key: 'edit',
              header: '',
              align: 'center',
              width: '72px',
              stickyRight: true,
              render: (row) => (
                <button
                  type="button"
                  onClick={() => openStockEditor(row)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition hover:border-primary/50 hover:text-primary"
                  aria-label={`Editar estoque de ${productMap[row.productId]?.name || row.productId}`}
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )
            }
          ]}
        />
        {filteredBalances.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            Nenhum produto encontrado para essa busca.
          </p>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Movimentações recentes"
        subtitle="Últimas entradas, saídas e ajustes"
      >
        <DataTable
          data={recentMovements}
          stickyHeader
          maxBodyHeight="min(42vh, 22rem)"
          columns={[
            {
              key: 'createdAt',
              header: 'Data',
              render: (row) => <span className="text-[#d8e5f4]">{formatShortDate(row.createdAt)}</span>
            },
            {
              key: 'productId',
              header: 'Produto',
              render: (row) => (
                <span className="font-medium text-[#eef5ff]">{productMap[row.productId]?.name || row.productId}</span>
              )
            },
            {
              key: 'type',
              header: 'Tipo',
              render: (row) => (
                <span
                  className={[
                    'inline-flex rounded-full px-2.5 py-1 text-xs font-medium',
                    row.type === 'entrada'
                      ? 'bg-emerald-500/10 text-emerald-300'
                      : row.type === 'saida'
                        ? 'bg-rose-500/10 text-rose-300'
                        : 'bg-white/10 text-[#c8d7ea]'
                  ]
                    .join(' ')
                    .trim()}
                >
                  {movementReasonLabels[row.type]}
                </span>
              )
            },
            {
              key: 'quantity',
              header: 'Quantidade',
              align: 'right',
              render: (row) => {
                const signedQuantity = resolveSignedMovementQuantity(row);
                return (
                  <span
                    className={[
                      'font-semibold tabular-nums',
                      signedQuantity > 0
                        ? 'text-emerald-300'
                        : signedQuantity < 0
                          ? 'text-rose-300'
                          : 'text-[#d8e5f4]'
                    ]
                      .join(' ')
                      .trim()}
                  >
                    {formatSignedQuantity(signedQuantity)}
                  </span>
                );
              }
            }
          ]}
        />
        {recentMovements.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            Nenhuma movimentação recente encontrada.
          </p>
        ) : null}
      </SectionCard>

      <SideDrawer
        open={Boolean(selectedBalance)}
        onClose={closeStockEditor}
        title={selectedBalance ? productMap[selectedBalance.productId]?.name || selectedBalance.productId : undefined}
      >
        {selectedBalance ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-text-secondary">Saldo atual</p>
                <p className="mt-1 text-2xl font-semibold text-white">{selectedBalance.quantity} un</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-text-secondary">Estoque mínimo</p>
                <p className="mt-1 text-2xl font-semibold text-white">{selectedBalance.minThreshold} un</p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div>
                <label htmlFor="inventory-adjustment-quantity" className="text-xs uppercase tracking-[0.08em] text-text-secondary">
                  Quantidade
                </label>
                <input
                  id="inventory-adjustment-quantity"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={adjustmentQuantity}
                  onChange={(event) => setAdjustmentQuantity(event.target.value.replace(/\D/g, ''))}
                  className="mt-2 w-full rounded-lg border border-white/10 bg-[#0f1824] px-3 py-2.5 text-sm text-white outline-none transition focus:border-primary/50"
                />
              </div>

              <div>
                <label htmlFor="inventory-adjustment-reason" className="text-xs uppercase tracking-[0.08em] text-text-secondary">
                  Motivo
                </label>
                <div className="relative mt-2">
                  <select
                  id="inventory-adjustment-reason"
                  value={adjustmentReason}
                  onChange={(event) => setAdjustmentReason(event.target.value as StockMovement['type'])}
                  className="pharma-select themed-select w-full rounded-lg border border-white/10 bg-[#0f1824] px-3 py-2.5 pr-10 text-sm text-white outline-none transition focus:border-primary/50"
                >
                  <option value="entrada">Entrada de estoque</option>
                  <option value="saida">Saída de estoque</option>
                  <option value="ajuste">Ajuste de estoque</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" />
                </div>
              </div>

              {adjustmentReason === 'ajuste' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => reviewStockAdjustment('add')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-background transition hover:bg-primary-dark"
                  >
                    Adicionar ao estoque
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewStockAdjustment('remove')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm font-semibold text-white transition hover:border-white/20"
                  >
                    Remover do estoque
                  </button>
                </div>
              ) : (
                <div>
                  <button
                    type="button"
                    onClick={() => reviewStockAdjustment()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-background transition hover:bg-primary-dark"
                  >
                    Revisar alteração
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </SideDrawer>

      <ModalShell
        open={Boolean(selectedBalance && pendingAdjustment)}
        onClose={() => setPendingAdjustment(null)}
        title="Confirmar movimentação"
      >
        {selectedBalance && pendingAdjustment ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-text-secondary">Produto</p>
                <p className="mt-1 text-base font-semibold text-white">
                  {productMap[selectedBalance.productId]?.name || selectedBalance.productId}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-text-secondary">Motivo</p>
                <p className="mt-1 text-base font-semibold text-white">{pendingAdjustment.reasonLabel}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-text-secondary">Saldo atual</p>
                <p className="mt-1 text-2xl font-semibold text-white">{selectedBalance.quantity} un</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-text-secondary">Novo saldo</p>
                <p className="mt-1 text-2xl font-semibold text-white">{pendingAdjustment.nextQuantity} un</p>
              </div>
            </div>

            <p className="text-sm text-text-secondary">
              {pendingAdjustment.movementType === 'ajuste'
                ? 'O saldo será ajustado para o valor informado.'
                : `A movimentação registrará ${formatSignedQuantity( pendingAdjustment.movementType === 'entrada' ? Math.abs(pendingAdjustment.movementQuantity) : -Math.abs(pendingAdjustment.movementQuantity) )} un neste item.`}
            </p>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingAdjustment(null)}
                disabled={applyingAdjustment}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-sm font-semibold text-white transition hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void applyStockAdjustment()}
                disabled={applyingAdjustment}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-70"
              >
                {applyingAdjustment ? (
                  <>
                    <ButtonSpinner className="text-background" />
                    Criando movimentação...
                  </>
                ) : (
                  'Confirmar alteração'
                )}
              </button>
            </div>
          </div>
        ) : null}
      </ModalShell>
    </div>
  );
};

export default InventoryPage;


