import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { AlertCircle, CheckCircle2, Circle, Printer, Shield } from 'lucide-react';
import RefreshButton from '@/components/ui/RefreshButton';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/Tabs';
import StatusBadge from '@/components/ui/StatusBadge';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import {
  getSalesOrders,
  getLabelUrl,
  toggleLabelPrinted,
  type SaleOrderRecord,
} from '@/services/orders.service';
import { formatCurrency, formatShortDate } from '@/utils/format';
import RetryLabelButton from '@/components/orders/RetryLabelButton';
import { getAccessToken } from '@/lib/api';

// ─── Date helpers ─────────────────────────────────────────────────────────────

const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'last_month';

const DATE_PRESETS: { id: DatePreset; label: string; getRange: () => { start: Date; end: Date } }[] = [
  {
    id: 'today',
    label: 'Hoje',
    getRange: () => { const d = new Date(); return { start: d, end: d }; },
  },
  {
    id: '7d',
    label: '7 dias',
    getRange: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 6);
      return { start, end };
    },
  },
  {
    id: '30d',
    label: '30 dias',
    getRange: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 29);
      return { start, end };
    },
  },
  {
    id: 'month',
    label: 'Este mês',
    getRange: () => {
      const n = new Date();
      return { start: new Date(n.getFullYear(), n.getMonth(), 1), end: n };
    },
  },
  {
    id: 'last_month',
    label: 'Mês passado',
    getRange: () => {
      const n = new Date();
      return {
        start: new Date(n.getFullYear(), n.getMonth() - 1, 1),
        end: new Date(n.getFullYear(), n.getMonth(), 0),
      };
    },
  },
];

// ─── Labels ───────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  orcamento: 'Orçamento',
  confirmado: 'Confirmado',
  pago: 'Pago',
  em_transito: 'Em trânsito',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado',
};

type StatusTone = 'default' | 'success' | 'warning' | 'danger' | 'info';

const STATUS_TONE: Record<string, StatusTone> = {
  draft: 'default',
  orcamento: 'info',
  confirmado: 'info',
  pago: 'success',
  em_transito: 'info',
  finalizado: 'success',
  cancelado: 'danger',
};

const PAYMENT_LABEL: Record<string, string> = {
  pix: 'PIX',
  credit_card: 'Cartão',
  cash: 'Dinheiro',
  fiado: 'Fiado',
  boleto: 'Boleto',
};

type PrintFilter = 'all' | 'printed' | 'not_printed';

const PRINT_FILTER_LABELS: Record<PrintFilter, string> = {
  all: 'Todos',
  not_printed: 'Não impresso',
  printed: 'Impresso',
};


// ─── Order row ────────────────────────────────────────────────────────────────

interface OrderRowProps {
  order: SaleOrderRecord;
  isPrinting: boolean;
  isToggling: boolean;
  onPrint: () => void;
  onTogglePrinted: () => void;
}

// Desktop: colunas alinhadas sob um cabeçalho discreto. Celular: cliente e total no topo.
const ORDER_GRID =
  'md:grid md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_7rem_8rem_7rem_5rem] md:items-start md:gap-6';

const iconBtnCls =
  'flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-white/[0.06] disabled:opacity-40';

const OrderRow = ({ order, isPrinting, isToggling, onPrint, onTogglePrinted }: OrderRowProps) => {
  const printed = !!order.label_printed_at;
  const statusLabel = STATUS_LABEL[order.order_status] ?? order.order_status;
  const statusTone = STATUS_TONE[order.order_status] ?? 'default';
  const paymentLabel = PAYMENT_LABEL[order.payment_type] ?? order.payment_type;
  const dateLabel = order.paid_at ? formatShortDate(order.paid_at) : formatShortDate(order.created_at);
  const productsLabel = order.products.map((p) => `${p.name} × ${p.quantity}`).join(', ');

  const actions = (
    <div className="flex items-center justify-end gap-0.5">
      <RetryLabelButton order={order} className={clsx(iconBtnCls, 'text-warn')} />
      <button
        type="button"
        onClick={onPrint}
        disabled={isPrinting}
        title="Imprimir etiqueta"
        aria-label="Imprimir etiqueta"
        className={clsx(iconBtnCls, 'text-text-secondary hover:text-text-primary')}
      >
        <Printer className={clsx('h-4 w-4', isPrinting && 'animate-pulse')} />
      </button>
      <button
        type="button"
        onClick={onTogglePrinted}
        disabled={isToggling}
        title={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
        aria-label={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
        aria-pressed={printed}
        className={clsx(iconBtnCls, printed ? 'text-ok' : 'text-text-secondary hover:text-text-primary')}
      >
        {printed ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
      </button>
    </div>
  );

  const insurance = order.include_insurance ? (
    <span className="inline-flex items-center gap-1 text-[12.5px] text-ok">
      <Shield className="h-3 w-3" aria-hidden="true" />
      Seguro
    </span>
  ) : null;

  return (
    <li className={clsx('border-b border-line py-3.5 transition-colors last:border-b-0 md:hover:bg-white/[0.025]', ORDER_GRID)}>
      {/* Cliente */}
      <div className="flex min-w-0 items-start justify-between gap-3 md:block">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-medium text-text-primary">{order.client_name}</p>
          <p className="mt-0.5 truncate text-[13px] tabular-nums text-text-secondary">{order.client_phone}</p>
        </div>
        {/* Celular: total e status à direita */}
        <div className="flex shrink-0 flex-col items-end gap-1 md:hidden">
          <span className="text-[15px] font-medium tabular-nums text-text-primary">{formatCurrency(order.total_amount)}</span>
          <StatusBadge label={statusLabel} tone={statusTone} />
        </div>
      </div>

      {/* Produtos */}
      <p className="mt-2 text-[13px] leading-5 text-text-secondary md:mt-0 md:pt-0.5" title={productsLabel}>
        {order.products.map((p, i) => (
          <span key={i}>
            {i > 0 ? ', ' : ''}
            <span className="text-text-primary">{p.name}</span>
            <span className="tabular-nums text-text-muted"> × {p.quantity}</span>
          </span>
        ))}
      </p>

      {/* Celular: pagamento, data, rastreio e ações */}
      <div className="mt-2 flex items-center justify-between gap-3 md:hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-text-secondary">
          <span>{paymentLabel}</span>
          <span className="tabular-nums">{dateLabel}</span>
          {order.order_tracking_code && (
            <span className="font-mono text-text-primary">{order.order_tracking_code}</span>
          )}
          {insurance}
        </div>
        <div className="-mr-2 shrink-0">{actions}</div>
      </div>

      {/* Desktop */}
      <p className="hidden pt-0.5 text-right text-[15px] font-medium tabular-nums text-text-primary md:block">
        {formatCurrency(order.total_amount)}
      </p>
      <div className="hidden flex-col items-end gap-1 pt-0.5 md:flex">
        <StatusBadge label={statusLabel} tone={statusTone} />
        <span className="text-[12.5px] text-text-secondary">{paymentLabel}</span>
        {insurance}
      </div>
      <div className="hidden pt-0.5 text-right md:block">
        <p className="text-[13px] tabular-nums text-text-secondary">{dateLabel}</p>
        {order.order_tracking_code && (
          <p className="mt-1 truncate font-mono text-[12px] text-text-primary" title={order.order_tracking_code}>
            {order.order_tracking_code}
          </p>
        )}
      </div>
      <div className="-mt-1 hidden md:block">{actions}</div>
    </li>
  );
};

// ─── Page ─────────────────────────────────────────────────────────────────────

const SalesOrdersPage = () => {
  const [datePreset, setDatePreset] = useState<DatePreset>('30d');
  const [orderStatus, setOrderStatus] = useState<string>('all');
  const [printFilter, setPrintFilter] = useState<PrintFilter>('all');
  const [orders, setOrders] = useState<SaleOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printingIds, setPrintingIds] = useState<Set<number>>(new Set());
  const [togglingIds, setTogglingIds] = useState<Set<number>>(new Set());
  const loadingRef = useRef(false);

  const { startDate, endDate } = useMemo(() => {
    const { start, end } = DATE_PRESETS.find((p) => p.id === datePreset)!.getRange();
    return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
  }, [datePreset]);

  const loadOrders = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (loadingRef.current && !silent) return;
      loadingRef.current = true;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await getSalesOrders({ startDate, endDate });
        setOrders(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha ao carregar pedidos.');
      } finally {
        setLoading(false);
        setRefreshing(false);
        loadingRef.current = false;
      }
    },
    [startDate, endDate]
  );

  useEffect(() => { void loadOrders(); }, [loadOrders]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (getAccessToken()) void loadOrders({ silent: true });
    }, 60000);
    return () => window.clearInterval(id);
  }, [loadOrders]);

  const handlePrint = useCallback(async (orderId: number) => {
    setPrintingIds((s) => new Set(s).add(orderId));
    try {
      const url = await getLabelUrl(orderId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao buscar etiqueta.');
    } finally {
      setPrintingIds((s) => { const n = new Set(s); n.delete(orderId); return n; });
    }
  }, []);

  const handleTogglePrinted = useCallback(async (orderId: number, currentPrintedAt: string | null) => {
    setTogglingIds((s) => new Set(s).add(orderId));
    setOrders((prev) =>
      prev.map((o) =>
        o.sale_order_id === orderId
          ? { ...o, label_printed_at: currentPrintedAt ? null : new Date().toISOString() }
          : o
      )
    );
    try {
      await toggleLabelPrinted(orderId);
    } catch (err) {
      setOrders((prev) =>
        prev.map((o) => (o.sale_order_id === orderId ? { ...o, label_printed_at: currentPrintedAt } : o))
      );
      setError(err instanceof Error ? err.message : 'Falha ao atualizar status de impressão.');
    } finally {
      setTogglingIds((s) => { const n = new Set(s); n.delete(orderId); return n; });
    }
  }, []);

  const filtered = useMemo(() => {
    let result = orderStatus === 'all' ? orders : orders.filter((o) => o.order_status === orderStatus);
    if (printFilter === 'printed') result = result.filter((o) => o.label_printed_at !== null);
    if (printFilter === 'not_printed') result = result.filter((o) => o.label_printed_at === null);
    return result;
  }, [orders, orderStatus, printFilter]);

  const tabCounts = useMemo(() => ({
    all: orders.length,
    confirmado: orders.filter((o) => o.order_status === 'confirmado').length,
    pago: orders.filter((o) => o.order_status === 'pago').length,
    em_transito: orders.filter((o) => o.order_status === 'em_transito').length,
    finalizado: orders.filter((o) => o.order_status === 'finalizado').length,
    cancelado: orders.filter((o) => o.order_status === 'cancelado').length,
  }), [orders]);

  const refreshAction = (
    <RefreshButton
      loading={refreshing}
      onClick={() => {
        void loadOrders({ silent: true });
      }}
      label="Atualizar pedidos"
    />
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pedidos de venda" description="Pipeline comercial com visão por status" />
        <ListPageSkeleton loadingLabel="Carregando pedidos de venda…" />
      </div>
    );
  }

  const segmentCls = (active: boolean) =>
    clsx(
      'h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
      active ? 'bg-white/[0.08] font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pedidos de venda"
        description="Pipeline comercial com visão por status"
      />

      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            className="flex flex-wrap items-center gap-1"
            role="radiogroup"
            aria-label="Período"
          >
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={datePreset === preset.id}
                onClick={() => setDatePreset(preset.id)}
                className={segmentCls(datePreset === preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Impressão da etiqueta">
              <span className="mr-1 hidden text-[13px] text-text-muted sm:inline">Impressão</span>
              {(['all', 'not_printed', 'printed'] as PrintFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={printFilter === f}
                  onClick={() => setPrintFilter(f)}
                  className={segmentCls(printFilter === f)}
                >
                  {PRINT_FILTER_LABELS[f]}
                </button>
              ))}
            </div>
            {refreshAction}
          </div>
        </div>

        <div className="border-t border-line pt-3">
          <Tabs
            value={orderStatus}
            onChange={setOrderStatus}
            items={[
              { value: 'all', label: 'Todos', count: tabCounts.all },
              { value: 'confirmado', label: 'Confirmados', count: tabCounts.confirmado },
              { value: 'pago', label: 'Pagos', count: tabCounts.pago },
              { value: 'em_transito', label: 'Em trânsito', count: tabCounts.em_transito },
              { value: 'finalizado', label: 'Finalizados', count: tabCounts.finalizado },
              { value: 'cancelado', label: 'Cancelados', count: tabCounts.cancelado },
            ]}
          />
        </div>

        {error && (
          <p className="flex items-center gap-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="border-t border-line py-12 text-center text-sm text-text-secondary">
          Nenhum pedido encontrado para este período.
        </p>
      ) : (
        <div className={clsx('min-w-0 transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
          <div
            className={clsx('hidden border-b border-line pb-2.5 text-[12.5px] text-text-secondary', ORDER_GRID)}
            role="presentation"
          >
            <span>Cliente</span>
            <span>Produtos</span>
            <span className="text-right">Total</span>
            <span className="text-right">Status e pagamento</span>
            <span className="text-right">Data</span>
            <span className="text-right">Etiqueta</span>
          </div>

          <ul>
            {filtered.map((order) => (
              <OrderRow
                key={order.sale_order_id}
                order={order}
                isPrinting={printingIds.has(order.sale_order_id)}
                isToggling={togglingIds.has(order.sale_order_id)}
                onPrint={() => handlePrint(order.sale_order_id)}
                onTogglePrinted={() => handleTogglePrinted(order.sale_order_id, order.label_printed_at)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default SalesOrdersPage;
