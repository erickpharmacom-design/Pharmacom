import { useEffect, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatCard from '@/components/ui/StatCard';
import DataTable from '@/components/ui/DataTable';
import Timeline from '@/components/ui/Timeline';
import StatusBadge from '@/components/ui/StatusBadge';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import { stockBalances, stockMovements } from '@/mocks/inventory';
import { products } from '@/mocks/products';
import { StockBalance, StockMovement } from '@/types/domain';
import { formatCurrency, formatShortDate } from '@/utils/format';
import { Pencil } from 'lucide-react';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

const movementReasonLabels: Record<StockMovement['type'], string> = {
  entrada: 'Entrada de estoque',
  saida: 'Saída de estoque',
  ajuste: 'Ajuste de estoque'
};

type PendingAdjustment = {
  movementType: StockMovement['type'];
  nextQuantity: number;
  movementQuantity: number;
  reasonLabel: string;
};

type AdjustmentAction = 'add' | 'remove';

const InventoryPage = () => {
  const [pageLoading, setPageLoading] = useState(true);
  const [balances, setBalances] = useState<StockBalance[]>(stockBalances);
  const [movements, setMovements] = useState<StockMovement[]>(stockMovements);
  const [selectedBalance, setSelectedBalance] = useState<StockBalance | null>(null);
  const [adjustmentQuantity, setAdjustmentQuantity] = useState('1');
  const [adjustmentReason, setAdjustmentReason] = useState<StockMovement['type']>('entrada');
  const [pendingAdjustment, setPendingAdjustment] = useState<PendingAdjustment | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const critical = balances.filter((stock) => stock.quantity < stock.minThreshold);
  const estimatedValue = balances.reduce((acc, balance) => {
    const product = productMap[balance.productId];
    if (!product) return acc;

    return acc + balance.quantity * product.price * (1 - product.margin);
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

  const applyStockAdjustment = () => {
    if (!selectedBalance || !pendingAdjustment) return;

    const updatedBalance = { ...selectedBalance, quantity: pendingAdjustment.nextQuantity };

    setBalances((current) =>
      current.map((balance) =>
        balance.productId === selectedBalance.productId && balance.warehouse === selectedBalance.warehouse
          ? updatedBalance
          : balance
      )
    );
    setSelectedBalance(updatedBalance);

    const product = productMap[selectedBalance.productId];
    setMovements((current) => [
      {
        id: `mov-${Date.now()}`,
        productId: selectedBalance.productId,
        type: pendingAdjustment.movementType,
        quantity: pendingAdjustment.movementQuantity,
        unitCost: product ? product.price * (1 - product.margin) : 0,
        createdAt: new Date().toISOString(),
        note: pendingAdjustment.reasonLabel
      },
      ...current
    ]);

    closeStockEditor();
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

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        <StatCard label="Valor estimado" value={formatCurrency(estimatedValue)} />
        <StatCard label="Itens críticos" value={critical.length} helper="Abaixo do mínimo" tone="alert" />
      </div>

      <SectionCard title="Saldo atual" subtitle="Visão por item">
        <DataTable
          data={balances}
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
      </SectionCard>

      <SectionCard title="Movimentações" subtitle="Eventos recentes">
        <Timeline
          items={movements.map((mov) => ({
            title: `${mov.type === 'entrada' ? 'Entrada' : mov.type === 'saida' ? 'Saída' : 'Ajuste'} • ${mov.quantity} un`,
            description: `${productMap[mov.productId]?.name || ''} — ${mov.note || ''}`,
            timestamp: `${formatShortDate(mov.createdAt)} · R$ ${mov.unitCost.toFixed(2)}`,
            tone: mov.type === 'entrada' ? 'success' : mov.type === 'saida' ? 'warning' : 'info'
          }))}
        />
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
                <select
                  id="inventory-adjustment-reason"
                  value={adjustmentReason}
                  onChange={(event) => setAdjustmentReason(event.target.value as StockMovement['type'])}
                  className="mt-2 w-full rounded-lg border border-white/10 bg-[#0f1824] px-3 py-2.5 text-sm text-white outline-none transition focus:border-primary/50"
                >
                  <option value="entrada">Entrada de estoque</option>
                  <option value="saida">Saída de estoque</option>
                  <option value="ajuste">Ajuste de estoque</option>
                </select>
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
                : `A movimentação registrará ${Math.abs(pendingAdjustment.movementQuantity)} un neste item.`}
            </p>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingAdjustment(null)}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-2.5 text-sm font-semibold text-white transition hover:border-white/20"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={applyStockAdjustment}
                className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background transition hover:bg-primary-dark"
              >
                Confirmar alteração
              </button>
            </div>
          </div>
        ) : null}
      </ModalShell>
    </div>
  );
};

export default InventoryPage;
