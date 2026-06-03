import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import Tabs from '@/components/ui/Tabs';
import StatusBadge from '@/components/ui/StatusBadge';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import { getSalesOrders, type SaleOrderRecord } from '@/services/orders.service';
import { formatCurrency, formatShortDate } from '@/utils/format';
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
  boleto: 'Boleto',
};

// ─── Order row ────────────────────────────────────────────────────────────────

const OrderRow = ({ order }: { order: SaleOrderRecord }) => (
  <>
    {/* Desktop */}
    <div className="hidden md:grid grid-cols-[minmax(140px,175px)_minmax(160px,1fr)_85px_105px_95px] items-start gap-x-4 border-b border-white/5 px-5 py-3.5 last:border-b-0 transition-colors hover:bg-white/[0.018]">
      {/* Cliente */}
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-[#eaf2ff]">{order.client_name}</p>
        <p className="mt-0.5 text-[12px] text-text-secondary">{order.client_phone}</p>
      </div>

      {/* Produtos com quantidade */}
      <div className="min-w-0 flex flex-wrap items-start gap-1 pt-[1px]">
        {order.products.map((p, i) => (
          <span
            key={i}
            className="inline-flex items-center gap-1 max-w-[210px] rounded-md border border-white/8 bg-white/[0.035] px-2 py-[3px] text-[11px] font-medium leading-snug text-[#c8d8ed]"
          >
            <span className="truncate">{p.name}</span>
            <span className="shrink-0 rounded bg-white/10 px-1 text-[10px] font-bold text-[#7ec8f0]">
              {p.quantity}
            </span>
          </span>
        ))}
      </div>

      {/* Total */}
      <p className="text-right text-[15px] font-bold tabular-nums text-white">
        {formatCurrency(order.total_amount)}
      </p>

      {/* Pagamento */}
      <div className="flex flex-col items-end gap-1.5">
        <span className="text-[12px] text-text-secondary">
          {PAYMENT_LABEL[order.payment_type] ?? order.payment_type}
        </span>
        <StatusBadge
          label={STATUS_LABEL[order.order_status] ?? order.order_status}
          tone={STATUS_TONE[order.order_status] ?? 'default'}
        />
      </div>

      {/* Data */}
      <div className="text-right">
        <p className="text-[12px] text-[#7a8fa8]">
          {order.paid_at ? formatShortDate(order.paid_at) : formatShortDate(order.created_at)}
        </p>
        {order.order_tracking_code && (
          <p className="mt-1 font-mono text-[11px] font-semibold text-[#7ec8f0]">
            {order.order_tracking_code}
          </p>
        )}
      </div>
    </div>

    {/* Mobile */}
    <div className="border-b border-white/5 px-4 py-4 last:border-b-0 md:hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#eaf2ff]">{order.client_name}</p>
          <p className="text-[12px] text-text-secondary">{order.client_phone}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-sm font-bold tabular-nums text-white">{formatCurrency(order.total_amount)}</p>
          <div className="mt-1">
            <StatusBadge
              label={STATUS_LABEL[order.order_status] ?? order.order_status}
              tone={STATUS_TONE[order.order_status] ?? 'default'}
            />
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1">
        {order.products.map((p, i) => (
          <span
            key={i}
            className="inline-flex items-center gap-1 max-w-[170px] rounded-md border border-white/8 bg-white/[0.035] px-2 py-[2px] text-[11px] text-[#c8d8ed]"
          >
            <span className="truncate">{p.name}</span>
            <span className="shrink-0 rounded bg-white/10 px-1 text-[10px] font-bold text-[#7ec8f0]">
              {p.quantity}
            </span>
          </span>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-secondary">
        <span>{PAYMENT_LABEL[order.payment_type] ?? order.payment_type}</span>
        {order.order_tracking_code && (
          <span className="font-mono font-semibold text-[#7ec8f0]">{order.order_tracking_code}</span>
        )}
        <span>{order.paid_at ? formatShortDate(order.paid_at) : formatShortDate(order.created_at)}</span>
      </div>
    </div>
  </>
);

// ─── Page ─────────────────────────────────────────────────────────────────────

const SalesOrdersPage = () => {
  const [datePreset, setDatePreset] = useState<DatePreset>('30d');
  const [orderStatus, setOrderStatus] = useState<string>('all');
  const [orders, setOrders] = useState<SaleOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const filtered = useMemo(() => {
    if (orderStatus === 'all') return orders;
    return orders.filter((o) => o.order_status === orderStatus);
  }, [orders, orderStatus]);

  const tabCounts = useMemo(() => ({
    all: orders.length,
    confirmado: orders.filter((o) => o.order_status === 'confirmado').length,
    pago: orders.filter((o) => o.order_status === 'pago').length,
    em_transito: orders.filter((o) => o.order_status === 'em_transito').length,
    finalizado: orders.filter((o) => o.order_status === 'finalizado').length,
    cancelado: orders.filter((o) => o.order_status === 'cancelado').length,
  }), [orders]);

  const refreshAction = (
    <button
      type="button"
      onClick={() => loadOrders({ silent: true })}
      disabled={refreshing}
      className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-text-secondary transition hover:bg-white/10 disabled:opacity-50"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
      Atualizar
    </button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pedidos de venda" description="Pipeline comercial com visão por status" />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando pedidos de venda..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pedidos de venda"
        description="Pipeline comercial com visão por status"
        action={refreshAction}
      />

      <SectionCard title="Período" subtitle="Selecione o intervalo de datas">
        <div className="flex flex-wrap gap-2">
          {DATE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setDatePreset(preset.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                datePreset === preset.id
                  ? 'border-primary/60 bg-primary/15 text-primary'
                  : 'border-white/10 bg-white/5 text-text-secondary hover:bg-white/10'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Pipeline" subtitle="Filtre por status">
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

        <div className="mt-4">
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-text-secondary">
              Nenhum pedido encontrado para este período.
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-white/6">
              {/* Header desktop */}
              <div className="hidden md:grid grid-cols-[minmax(140px,175px)_minmax(160px,1fr)_85px_105px_95px] gap-x-4 border-b border-white/8 bg-white/[0.025] px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                <span>Cliente</span>
                <span>Produtos</span>
                <span className="text-right">Total</span>
                <span className="text-right">Pagamento</span>
                <span className="text-right">Data</span>
              </div>

              {filtered.map((order) => (
                <OrderRow key={order.sale_order_id} order={order} />
              ))}
            </div>
          )}
        </div>
      </SectionCard>
    </div>
  );
};

export default SalesOrdersPage;
