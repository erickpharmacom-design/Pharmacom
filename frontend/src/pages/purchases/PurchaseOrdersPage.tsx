import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PackageCheck, Pencil, Plus, Trash2, Truck, Undo2, Wallet } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Tabs from '@/components/ui/Tabs';
import SideDrawer from '@/components/ui/SideDrawer';
import StatusBadge from '@/components/ui/StatusBadge';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import {
  deletePurchase,
  getPurchase,
  listPurchases,
  undoPurchasePayment,
  type Purchase,
  type PurchaseDetail,
  type PurchaseStatus
} from '@/services/purchases.service';
import { PayPurchaseDialog, PurchaseDialog, ReceivePurchaseDialog, SupplierTermsDialog } from './PurchaseDialogs';
import { money, qty, STATUS_LABEL } from './purchaseMath';

const br = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');
const TONE: Record<PurchaseStatus, 'default' | 'success' | 'warning' | 'info'> = {
  draft: 'default',
  confirmed: 'warning',
  received: 'success',
  cancelled: 'default'
};

type Filter = 'open' | 'draft' | 'confirmed' | 'received' | 'all';

const PurchaseDrawer = ({
  purchaseId,
  today,
  canEdit,
  canDelete,
  onClose,
  onEdit,
  onPay,
  onReceive,
  onChanged
}: {
  purchaseId: number | null;
  today: string;
  canEdit: boolean;
  canDelete: boolean;
  onClose: () => void;
  onEdit: (detail: PurchaseDetail) => void;
  onPay: (detail: PurchaseDetail) => void;
  onReceive: (detail: PurchaseDetail) => void;
  onChanged: () => void;
}) => {
  const query = useQuery({ queryKey: ['purchases', 'detail', purchaseId], queryFn: () => getPurchase(purchaseId!), enabled: purchaseId !== null });
  const detail = query.data;
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  };
  const purchase = detail?.purchase;
  const late = purchase?.status === 'confirmed' && purchase.expectedDelivery !== null && purchase.expectedDelivery < today;

  return (
    <SideDrawer open={purchaseId !== null} onClose={onClose} title={purchaseId ? `Compra #${purchaseId}` : 'Compra'} panelClassName="w-[min(560px,100vw)]">
      {!detail || !purchase ? (
        <div className="h-48 animate-pulse rounded-xl bg-white/[0.04]" />
      ) : (
        <div className="space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-[17px] font-semibold text-text-primary">{purchase.supplierName}</span>
              <span className="mt-0.5 block text-[13px] text-text-secondary">
                Compra de {br(purchase.orderDate)} · {purchase.currency === 'USD' ? `em dólar a ${purchase.exchangeRate?.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}` : 'em real'}
              </span>
            </div>
            <StatusBadge label={STATUS_LABEL[purchase.status]} tone={TONE[purchase.status]} />
          </div>

          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            {[
              ['Mercadoria', money(detail.totals.goodsBrl)],
              ['Frete do freteiro', detail.totals.freightBrl > 0 ? `${money(detail.totals.freightBrl)} · ${purchase.freightSupplierName ?? ''}` : '—'],
              ['Total', money(detail.totals.totalBrl)],
              ['Entrega prevista', br(purchase.expectedDelivery)],
              ['Pago em', purchase.paidOn ? `${br(purchase.paidOn)} · ${purchase.paymentAccountName ?? ''}` : '—'],
              ['Recebida em', br(purchase.receivedOn)]
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-muted">{label}</dt>
                <dd className="tabular-nums text-text-primary">{value}</dd>
              </div>
            ))}
          </dl>
          {late && <p className="rounded-xl bg-warn/10 px-3 py-2 text-[13px] text-warn">Entrega prevista para {br(purchase.expectedDelivery)} e ainda não recebida.</p>}

          <section>
            <h4 className="mb-2 text-[14px] font-semibold text-text-primary">Itens</h4>
            <ul className={clsx('divide-y divide-white/[0.06]', GLASS_CARD)}>
              {detail.items.map((item) => (
                <li key={item.id} className="px-3 py-2.5 text-[13px]">
                  <div className="flex justify-between gap-3">
                    <span className="min-w-0 truncate text-text-primary">{item.productName}</span>
                    <span className="shrink-0 font-medium tabular-nums text-text-primary">{money(item.finalUnitCost)}/un</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-[12px] text-text-muted">
                    <span>
                      {qty(item.quantity)} × {money(item.unitPrice, purchase.currency, purchase.currency === 'USD' ? 2 : 2)}
                      {item.freightShare > 0 && ` + frete ${money(item.freightShare)}`}
                    </span>
                    {purchase.status !== 'draft' && (
                      <span>
                        Recebido {qty(item.receivedQuantity)} de {qty(item.quantity)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {detail.payments.length > 0 && (
            <section>
              <h4 className="mb-2 text-[14px] font-semibold text-text-primary">Saídas no caixa</h4>
              <ul className={clsx('divide-y divide-white/[0.06]', GLASS_CARD)}>
                {detail.payments.map((payment) => (
                  <li key={payment.expenseId} className="flex justify-between gap-3 px-3 py-2.5 text-[13px]">
                    <span className="min-w-0">
                      <span className="block truncate text-text-primary">{payment.description}</span>
                      <span className="text-[12px] text-text-muted">
                        {br(payment.paidOn)} · {payment.accountName ?? '—'} · Compra de estoque
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums text-text-primary">{money(payment.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {purchase.notes && <p className="text-[13px] text-text-secondary">{purchase.notes}</p>}

          <div className="flex flex-wrap gap-2">
            {purchase.status === 'draft' && canEdit && (
              <>
                <Button variant="primary" onClick={() => onPay(detail)} disabled={busy}>
                  <Wallet className="h-4 w-4" /> Registrar pagamento
                </Button>
                <Button onClick={() => onEdit(detail)} disabled={busy}>
                  <Pencil className="h-4 w-4" /> Editar
                </Button>
              </>
            )}
            {purchase.status === 'draft' && canDelete && (
              <Button variant="ghost" disabled={busy} onClick={() => void run(async () => { await deletePurchase(purchase.id); onClose(); }, 'Rascunho removido.')}>
                <Trash2 className="h-4 w-4" /> Remover
              </Button>
            )}
            {purchase.status === 'confirmed' && canEdit && (
              <Button variant="primary" onClick={() => onReceive(detail)} disabled={busy}>
                <PackageCheck className="h-4 w-4" /> Registrar chegada
              </Button>
            )}
            {purchase.status === 'confirmed' && purchase.receivedQuantity === 0 && canDelete && (
              <Button variant="ghost" disabled={busy} onClick={() => void run(() => undoPurchasePayment(purchase.id), 'Pagamento desfeito. A compra voltou para rascunho.')}>
                <Undo2 className="h-4 w-4" /> Desfazer pagamento
              </Button>
            )}
          </div>
        </div>
      )}
    </SideDrawer>
  );
};

const PurchaseOrdersPage = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const query = useQuery({ queryKey: ['purchases', 'list'], queryFn: listPurchases });
  const data = query.data;
  const today = data?.today ?? new Date().toISOString().slice(0, 10);
  const [filter, setFilter] = useState<Filter>('open');
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<PurchaseDetail | null | 'new'>(null);
  const [paying, setPaying] = useState<PurchaseDetail | null>(null);
  const [receiving, setReceiving] = useState<PurchaseDetail | null>(null);
  const [suppliersOpen, setSuppliersOpen] = useState(false);

  const purchases = data?.purchases ?? [];
  const shown = useMemo(
    () =>
      purchases.filter((item) =>
        filter === 'all' ? true : filter === 'open' ? item.status === 'draft' || item.status === 'confirmed' : item.status === filter
      ),
    [purchases, filter]
  );
  const inTransit = purchases.filter((item) => item.status === 'confirmed');
  const inTransitValue = inTransit.reduce((sum, item) => sum + item.openBrl, 0);
  const late = inTransit.filter((item) => item.expectedDelivery && item.expectedDelivery < today);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['purchases'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    void queryClient.invalidateQueries({ queryKey: ['finance'] });
  };

  const counts = (status: Filter) =>
    purchases.filter((item) => (status === 'all' ? true : status === 'open' ? item.status === 'draft' || item.status === 'confirmed' : item.status === status)).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compras"
        description="Compras em real ou dólar, frete do freteiro rateado, pagamento e chegada no estoque"
        action={
          <div className="flex flex-wrap gap-2">
            {can('suppliers', 'edit') || can('purchases', 'edit') ? (
              <Button onClick={() => setSuppliersOpen(true)} disabled={!data}>
                <Truck className="h-4 w-4" /> Fornecedores e freteiros
              </Button>
            ) : null}
            {can('purchases', 'create') && (
              <Button variant="primary" onClick={() => setEditing('new')} disabled={!data}>
                <Plus className="h-4 w-4" /> Nova compra
              </Button>
            )}
          </div>
        }
      />

      {query.isPending ? (
        <div className={clsx('h-64 animate-pulse', GLASS_CARD)} />
      ) : !data ? (
        <EmptyState
          title="Não foi possível carregar as compras"
          description={query.error instanceof Error ? query.error.message : undefined}
          action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ['Em trânsito', `${inTransit.length} compra${inTransit.length === 1 ? '' : 's'}`, money(inTransitValue)],
              ['Rascunhos', `${purchases.filter((item) => item.status === 'draft').length} a pagar`, money(purchases.filter((item) => item.status === 'draft').reduce((sum, item) => sum + item.totalBrl, 0))],
              ['Atrasadas', late.length ? `${late.length} além da entrega prevista` : 'Nenhuma', late.length ? money(late.reduce((sum, item) => sum + item.totalBrl, 0)) : '—']
            ].map(([label, detail, value]) => (
              <div key={label} className={clsx('p-4', GLASS_CARD)}>
                <span className="block text-[12.5px] text-text-muted">{label}</span>
                <span className="mt-1 block text-[20px] font-semibold tabular-nums text-text-primary">{value}</span>
                <span className="text-[12.5px] text-text-secondary">{detail}</span>
              </div>
            ))}
          </div>

          <Tabs
            value={filter}
            onChange={(value) => setFilter(value as Filter)}
            items={[
              { value: 'open', label: 'Abertas', count: counts('open') },
              { value: 'draft', label: 'Rascunho', count: counts('draft') },
              { value: 'confirmed', label: 'Em trânsito', count: counts('confirmed') },
              { value: 'received', label: 'Recebidas', count: counts('received') },
              { value: 'all', label: 'Todas', count: counts('all') }
            ]}
          />

          {shown.length === 0 ? (
            <EmptyState
              title={purchases.length === 0 ? 'Nenhuma compra lançada' : 'Nada neste filtro'}
              description={purchases.length === 0 ? 'Lance a primeira compra: fornecedor, moeda, produtos e freteiro.' : undefined}
            />
          ) : (
            <ul className="space-y-2">
              {shown.map((item: Purchase) => {
                const isLate = item.status === 'confirmed' && item.expectedDelivery !== null && item.expectedDelivery < today;
                return (
                  <li key={item.id}>
                    <button type="button" onClick={() => setSelected(item.id)} className={clsx('grid w-full grid-cols-2 gap-x-4 gap-y-1 p-4 text-left sm:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_auto] sm:items-center', GLASS_CARD_INTERACTIVE)}>
                      <span className="col-span-2 min-w-0 sm:col-span-1">
                        <span className="block truncate text-[14px] font-medium text-text-primary">
                          #{item.id} · {item.supplierName}
                        </span>
                        <span className="text-[12.5px] text-text-muted">
                          {br(item.orderDate)} · {item.itemsCount} {item.itemsCount === 1 ? 'produto' : 'produtos'} · {item.currency === 'USD' ? 'dólar' : 'real'}
                          {item.freightSupplierName ? ` · frete ${item.freightSupplierName}` : ''}
                        </span>
                      </span>
                      <span className="text-[13px]">
                        <span className="block text-[11.5px] text-text-muted">Total</span>
                        <span className="tabular-nums text-text-primary">{money(item.totalBrl)}</span>
                      </span>
                      <span className="text-[13px]">
                        <span className="block text-[11.5px] text-text-muted">Entrega prevista</span>
                        <span className={clsx('tabular-nums', isLate ? 'text-warn' : 'text-text-primary')}>{br(item.expectedDelivery)}</span>
                      </span>
                      <span className="text-[13px]">
                        <span className="block text-[11.5px] text-text-muted">Recebido</span>
                        <span className="tabular-nums text-text-primary">
                          {item.status === 'draft' ? '—' : `${qty(item.receivedQuantity)} de ${qty(item.quantity)}`}
                        </span>
                      </span>
                      <span className="justify-self-start sm:justify-self-end">
                        <StatusBadge label={isLate ? 'Atrasada' : STATUS_LABEL[item.status]} tone={isLate ? 'danger' : TONE[item.status]} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <PurchaseDrawer
        purchaseId={selected}
        today={today}
        canEdit={can('purchases', 'edit')}
        canDelete={can('purchases', 'delete')}
        onClose={() => setSelected(null)}
        onEdit={(detail) => setEditing(detail)}
        onPay={setPaying}
        onReceive={setReceiving}
        onChanged={refresh}
      />
      {data && (
        <>
          <PurchaseDialog
            open={editing !== null}
            editing={editing === 'new' ? null : editing}
            suppliers={data.suppliers}
            today={today}
            onClose={() => setEditing(null)}
            onSaved={(id) => {
              setEditing(null);
              refresh();
              setSelected(id);
            }}
          />
          <PayPurchaseDialog
            open={paying !== null}
            detail={paying}
            accounts={data.accounts}
            today={today}
            onClose={() => setPaying(null)}
            onSaved={() => {
              setPaying(null);
              refresh();
            }}
          />
          <ReceivePurchaseDialog
            open={receiving !== null}
            detail={receiving}
            today={today}
            onClose={() => setReceiving(null)}
            onSaved={() => {
              setReceiving(null);
              refresh();
            }}
          />
          <SupplierTermsDialog
            open={suppliersOpen}
            suppliers={data.suppliers}
            onClose={() => setSuppliersOpen(false)}
            onSaved={() => {
              setSuppliersOpen(false);
              refresh();
            }}
          />
        </>
      )}
    </div>
  );
};

export default PurchaseOrdersPage;
