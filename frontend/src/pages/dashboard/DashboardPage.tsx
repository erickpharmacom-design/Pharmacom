import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import clsx from 'clsx';
import { Check, CheckCircle2, ChevronDown, Circle, Copy, Printer, Search, ShieldCheck, UserRoundCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import PageHeader from '@/components/ui/PageHeader';
import RefreshButton from '@/components/ui/RefreshButton';
import { DatePickerButton, toIsoDate, formatDateRange } from '@/components/ui/DateRangePicker';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { useQueryClient } from '@tanstack/react-query';
import { getLabelUrl, toggleLabelPrinted, type SaleOrderRecord } from '@/services/orders.service';
import { requestFresh } from '@/lib/freshRequests';
import { updateCachedOrders } from '@/utils/orderCache';
import { dashboardKeys, errorMessage, useRefreshDashboard, useSalesOrders } from './dashboardQueries';
import SalesScoreboard from './SalesScoreboard';
import CrmIndicators from './CrmIndicators';
import TopSellersCard from './TopSellersCard';
import AthletePerformanceSection from './AthletePerformanceSection';
import OrderDetailDrawer from './OrderDetailDrawer';
import { PAYMENT_LABEL, getTrackingStatusInfo, formatDateOnly } from './orderFormatting';

const getMonthStart = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1);
};

// ─── Date presets ─────────────────────────────────────────────────────────────

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';
type PrintFilter = 'all' | 'printed' | 'not_printed';

const PRINT_FILTER_OPTIONS: { value: PrintFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'not_printed', label: 'Não impresso' },
  { value: 'printed', label: 'Impresso' },
];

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
  { id: 'custom', label: 'Período', getRange: () => ({ start: getMonthStart(), end: new Date() }) },
];

// ─── Status de rastreio: texto colorido com ponto (sem caixa) ─────────────────

const trackingTone = (style: string) => {
  if (style.includes('emerald')) return { text: 'text-ok', dot: 'bg-ok' };
  if (style.includes('rose')) return { text: 'text-danger', dot: 'bg-danger' };
  if (/amber|yellow|orange/.test(style)) return { text: 'text-warn', dot: 'bg-warn' };
  if (/blue|sky|violet/.test(style)) return { text: 'text-primary', dot: 'bg-primary' };
  return { text: 'text-text-secondary', dot: 'bg-text-muted' };
};

const TrackingStatus = ({ status }: { status: string }) => {
  const info = getTrackingStatusInfo(status);
  const tone = trackingTone(info.style);
  return (
    <span className={clsx('inline-flex items-center gap-1.5 text-[12.5px]', tone.text)}>
      <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', tone.dot)} aria-hidden="true" />
      {info.label}
    </span>
  );
};

// ─── KPI (número sem caixa) ───────────────────────────────────────────────────

const Kpi = ({ label, value, helper }: { label: string; value: string | number; helper?: string }) => (
  <div className="min-w-0 md:border-l md:border-line md:pl-6 md:first:border-l-0 md:first:pl-0">
    <p className="text-[13px] text-text-secondary">{label}</p>
    <p className="mt-1 truncate text-2xl font-semibold tabular-nums text-text-primary">{value}</p>
    {helper && <p className="mt-0.5 truncate text-[12.5px] text-text-muted">{helper}</p>}
  </div>
);

// ─── Order row ────────────────────────────────────────────────────────────────

// Desktop largo: colunas alinhadas. Abaixo de xl: linha empilhada (nome primeiro).
const ORDER_GRID =
  'xl:grid xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_6.5rem_6rem_7rem_5rem_minmax(0,1fr)_4.75rem] xl:items-start xl:gap-x-4';

interface OrderRowProps {
  order: SaleOrderRecord;
  isPrinting: boolean;
  isToggling: boolean;
  onPrint: () => void;
  onTogglePrinted: () => void;
  onOpenDetail: () => void;
}

const iconBtn =
  'flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:opacity-40';

const OrderRow = ({ order, isPrinting, isToggling, onPrint, onTogglePrinted, onOpenDetail }: OrderRowProps) => {
  const [copied, setCopied] = useState(false);
  const printed = !!order.label_printed_at;

  const copyTracking = (event: ReactMouseEvent) => {
    event.stopPropagation();
    if (!order.order_tracking_code) return;
    navigator.clipboard.writeText(order.order_tracking_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handlePrintClick = (event: ReactMouseEvent) => {
    event.stopPropagation();
    onPrint();
  };

  const handleTogglePrintedClick = (event: ReactMouseEvent) => {
    event.stopPropagation();
    onTogglePrinted();
  };

  const hasAdditions = order.shipping_value > 0
    || order.insurance_value > 0
    || order.payment_fee_value > 0;
  const finalAmount = order.total_amount;
  const deliveryLabel = (order.shipping_value ?? 0) > 0 || order.order_tracking_status
    ? 'Frete (Melhor Envio)'
    : 'Entrega presencial';

  const products = order.products.length > 0 ? (
    <div className="space-y-0.5">
      {order.products.map((product, i) => (
        <p key={i} className="truncate text-[13px] leading-snug text-text-secondary">
          {product.brand && <span className="text-text-muted">{product.brand} · </span>}
          <span>{product.name}</span>
          {product.quantity > 1 && (
            <span className="ml-1.5 tabular-nums text-text-muted">×{product.quantity}</span>
          )}
        </p>
      ))}
    </div>
  ) : (
    <span className="text-[13px] text-text-muted">—</span>
  );

  const tracking = (
    <div className="min-w-0 space-y-1">
      {order.order_tracking_code ? (
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate font-mono text-[12px] text-text-primary">{order.order_tracking_code}</span>
          <button
            type="button"
            onClick={copyTracking}
            title="Copiar código"
            aria-label="Copiar código de rastreio"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-white/[0.06] hover:text-text-primary"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      ) : (
        <p className="text-[12.5px] text-text-secondary">{deliveryLabel}</p>
      )}
      {order.order_tracking_status && <TrackingStatus status={order.order_tracking_status} />}
      <p
        className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-text-secondary"
        title={`Vendedor responsável: ${order.seller_name ?? 'Não informado'}`}
      >
        <UserRoundCheck className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
        <span className="truncate">{order.seller_name ?? 'Não informado'}</span>
      </p>
    </div>
  );

  const actions = (
    <div className="flex items-center justify-end gap-0.5">
      <button
        type="button"
        onClick={handlePrintClick}
        disabled={isPrinting}
        title="Imprimir etiqueta"
        aria-label="Imprimir etiqueta"
        className={clsx(iconBtn, 'text-text-secondary hover:bg-white/[0.06] hover:text-text-primary')}
      >
        <Printer className={clsx('h-4 w-4', isPrinting && 'animate-pulse')} />
      </button>
      <button
        type="button"
        onClick={handleTogglePrintedClick}
        disabled={isToggling}
        title={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
        aria-label={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
        aria-pressed={printed}
        className={clsx(
          iconBtn,
          printed ? 'text-ok hover:bg-ok/10' : 'text-text-secondary hover:bg-white/[0.06] hover:text-text-primary'
        )}
      >
        {printed ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
      </button>
    </div>
  );

  const clientCell = (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1.5">
        <p className="truncate text-[15px] font-medium text-text-primary">{order.client_name}</p>
        {order.include_insurance && (
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-ok" aria-label="Com seguro" />
        )}
      </div>
      <p className="mt-0.5 truncate text-[13px] tabular-nums text-text-secondary">{formatPhoneBR(order.client_phone)}</p>
    </div>
  );

  const additions = hasAdditions ? (
    <div className="mt-0.5 space-y-0.5 text-[12px] tabular-nums text-text-muted">
      {order.shipping_value > 0 && <p title="Frete">+ {formatCurrency(order.shipping_value)} frete</p>}
      {order.insurance_value > 0 && <p title="Seguro">+ {formatCurrency(order.insurance_value)} seguro</p>}
      {order.payment_fee_value > 0 && <p title="Taxa de pagamento">+ {formatCurrency(order.payment_fee_value)} taxa</p>}
    </div>
  ) : null;

  const discountText = order.discount > 0 ? `− ${formatCurrency(order.discount)}` : formatCurrency(0);

  return (
    <li
      onClick={onOpenDetail}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpenDetail();
        }
      }}
      className={clsx(
        'cursor-pointer border-b border-line py-4 transition-colors last:border-b-0 focus:outline-none focus-visible:bg-white/[0.025] xl:py-3.5 xl:hover:bg-white/[0.025]',
        ORDER_GRID
      )}
    >
      {/* Desktop largo: uma célula por coluna */}
      <div className="hidden xl:contents">
        {clientCell}
        {products}
        <div className="text-right">
          <p className="text-sm tabular-nums text-text-primary">{formatCurrency(order.subtotal)}</p>
          {additions}
        </div>
        <p className={clsx('text-right text-sm tabular-nums', order.discount > 0 ? 'text-text-primary' : 'text-text-muted')}>
          {discountText}
        </p>
        <p className="text-right text-[15px] font-semibold tabular-nums text-text-primary">{formatCurrency(finalAmount)}</p>
        <div className="text-right">
          <p className="text-[13px] tabular-nums text-text-secondary">{order.paid_at ? formatDateOnly(order.paid_at) : '—'}</p>
          <p className="mt-0.5 text-[12px] text-text-muted">{PAYMENT_LABEL[order.payment_type] ?? order.payment_type}</p>
        </div>
        {tracking}
        {actions}
      </div>

      {/* Celular e telas médias: nome e valor final primeiro */}
      <div className="xl:hidden">
        <div className="flex items-start justify-between gap-3">
          {clientCell}
          <div className="shrink-0 text-right">
            <p className="text-[15px] font-semibold tabular-nums text-text-primary">{formatCurrency(finalAmount)}</p>
            <p className="mt-0.5 text-[12.5px] tabular-nums text-text-secondary">
              {order.paid_at ? formatDateOnly(order.paid_at) : '—'} · {PAYMENT_LABEL[order.payment_type] ?? order.payment_type}
            </p>
          </div>
        </div>

        <div className="mt-2">{products}</div>

        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] tabular-nums text-text-muted">
          <span>Total {formatCurrency(order.subtotal)}</span>
          {order.discount > 0 && <span>Desconto {discountText}</span>}
          {order.shipping_value > 0 && <span>Frete + {formatCurrency(order.shipping_value)}</span>}
          {order.insurance_value > 0 && <span>Seguro + {formatCurrency(order.insurance_value)}</span>}
          {order.payment_fee_value > 0 && <span>Taxa + {formatCurrency(order.payment_fee_value)}</span>}
        </p>

        <div className="mt-2 flex items-end justify-between gap-3">
          {tracking}
          {actions}
        </div>
      </div>
    </li>
  );
};

// ─── Dashboard page ───────────────────────────────────────────────────────────

const segmentCls = (active: boolean) =>
  clsx(
    'h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
    active ? 'bg-white/[0.08] font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'
  );

const DashboardPage = () => {
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [customStart, setCustomStart] = useState(toIsoDate(getMonthStart()));
  const [customEnd, setCustomEnd] = useState(toIsoDate(new Date()));

  const { startDate, endDate } = useMemo(() => {
    if (datePreset === 'custom') return { startDate: customStart, endDate: customEnd };
    const { start, end } = DATE_PRESETS.find((p) => p.id === datePreset)!.getRange();
    return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
  }, [datePreset, customStart, customEnd]);

  const [search, setSearch] = useState('');
  const [printFilter, setPrintFilter] = useState<PrintFilter>('all');
  const [printingIds, setPrintingIds] = useState<Set<number>>(new Set());
  const [togglingIds, setTogglingIds] = useState<Set<number>>(new Set());
  const [selectedOrder, setSelectedOrder] = useState<SaleOrderRecord | null>(null);

  const queryClient = useQueryClient();
  const ordersKey = useMemo(() => dashboardKeys.orders(startDate, endDate), [startDate, endDate]);
  const { data: ordersData, isPending: loading, error: ordersError } = useSalesOrders(startDate, endDate);
  const orders = useMemo(() => ordersData ?? [], [ordersData]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshDashboard = useRefreshDashboard();
  const error = actionError ?? (ordersError ? errorMessage(ordersError, 'Falha ao carregar vendas.') : null);

  // Mudanças locais (etiqueta impressa) vão direto para o cache do React Query.
  const setOrders = useCallback(
    (update: (prev: SaleOrderRecord[]) => SaleOrderRecord[]) =>
      queryClient.setQueryData<SaleOrderRecord[]>(ordersKey, (prev) => updateCachedOrders(prev, update)),
    [queryClient, ordersKey]
  );

  const refreshOrders = useCallback(async () => {
    setRefreshing(true);
    setActionError(null);
    const updated = await refreshDashboard();
    setRefreshing(false);
    if (updated) {
      toast.success('Dados atualizados', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } else {
      toast.error('Não foi possível atualizar', {
        description: 'Tente novamente em alguns instantes.'
      });
    }
  }, [refreshDashboard]);

  const handlePrint = useCallback(async (orderId: number) => {
    setPrintingIds((s) => new Set(s).add(orderId));
    try {
      const url = await getLabelUrl(orderId);
      window.open(url, '_blank', 'noopener,noreferrer');
      setActionError(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Falha ao buscar etiqueta.');
    } finally {
      setPrintingIds((s) => { const n = new Set(s); n.delete(orderId); return n; });
    }
  }, []);

  const handleTogglePrinted = useCallback(async (orderId: number, currentPrintedAt: string | null) => {
    setTogglingIds((s) => new Set(s).add(orderId));
    // Uma busca em andamento traria o estado antigo e desfaria a marcação otimista.
    await queryClient.cancelQueries({ queryKey: ordersKey });
    setOrders((prev) =>
      prev.map((o) =>
        o.sale_order_id === orderId
          ? { ...o, label_printed_at: currentPrintedAt ? null : new Date().toISOString() }
          : o
      )
    );
    try {
      await toggleLabelPrinted(orderId);
      setActionError(null);
      // O backend guarda os pedidos em cache por alguns segundos (compartilhado entre
      // usuários); pede dados novos para o cache dele não devolver o estado antigo.
      requestFresh();
    } catch (err) {
      setOrders((prev) =>
        prev.map((o) => (o.sale_order_id === orderId ? { ...o, label_printed_at: currentPrintedAt } : o))
      );
      setActionError(err instanceof Error ? err.message : 'Falha ao atualizar status de impressão.');
    } finally {
      // Sempre recarrega: o cancelQueries acima pode ter interrompido a busca do período.
      void queryClient.invalidateQueries({ queryKey: ordersKey });
      setTogglingIds((s) => { const n = new Set(s); n.delete(orderId); return n; });
    }
  }, [queryClient, ordersKey, setOrders]);

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const filteredOrders = useMemo(() => {
    let result = search.trim()
      ? orders.filter((o) => {
          const t = norm(search);
          return (
            norm(o.client_name ?? '').includes(t) ||
            (o.client_phone ?? '').includes(search.replace(/\D/g, '')) ||
            (o.order_tracking_code ?? '').toLowerCase().includes(t) ||
            norm(o.seller_name ?? '').includes(t) ||
            o.products.some((p) => norm(p.name).includes(t))
          );
        })
      : orders;
    if (printFilter === 'printed') result = result.filter((o) => o.label_printed_at !== null);
    if (printFilter === 'not_printed') result = result.filter((o) => o.label_printed_at === null);
    return result;
  }, [orders, search, printFilter]);

  const totalRevenue = orders.reduce((s, o) => s + o.total_amount, 0);
  const paidOrders = orders.filter((o) => o.payment_status === 'paid');
  const paidRevenue = paidOrders.reduce((s, o) => s + o.total_amount, 0);
  const avgTicket = orders.length > 0 ? totalRevenue / orders.length : 0;
  const totalItems = orders.reduce((s, o) => s + o.items_count, 0);
  const totalShipping = orders.reduce((s, o) => s + o.shipping_value, 0);
  const totalUnitsSold = orders.reduce((s, o) => s + o.products.reduce((ps, p) => ps + p.quantity, 0), 0);

  const dateRangeLabel = useMemo(() => {
    const start = new Date(startDate + 'T00:00:00');
    const end = new Date(endDate + 'T00:00:00');
    return startDate === endDate
      ? new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }).format(start)
      : formatDateRange(start, end);
  }, [startDate, endDate]);

  const insightSections = (
    <div className="border-b border-line">
      <SalesScoreboard />
      <TopSellersCard />
      <AthletePerformanceSection />
      <CrmIndicators />
    </div>
  );

  if (loading) {
    return (
      <div className="space-y-8">
        <PageHeader title="Início" description={`Vendas · ${dateRangeLabel}`} compact />
        {insightSections}
        <div aria-busy="true" aria-label="Carregando pedidos">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="flex items-center gap-3 border-b border-line py-4">
              <span className="flex flex-1 flex-col gap-2">
                <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
                <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
              </span>
              <span className="h-3.5 w-20 animate-pulse rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const listHeader = (
    <div
      className={clsx('hidden border-b border-line pb-2.5 text-[12.5px] text-text-secondary', ORDER_GRID)}
      role="presentation"
    >
      <span>Cliente</span>
      <span>Produtos</span>
      <span className="text-right">Total</span>
      <span className="text-right">Desconto</span>
      <span className="text-right">Valor final</span>
      <span className="text-right">Data</span>
      <span>Entrega e vendedor</span>
      <span />
    </div>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Início"
        description={`Vendas de ${dateRangeLabel}`}
        compact
      />

      {insightSections}

      {/* Pedidos do período */}
      <section className="min-w-0 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-text-primary">Pedidos do período</h2>
            {orders.length > 0 && (
              <p className="mt-0.5 text-[13px] tabular-nums text-text-secondary">
                {filteredOrders.length !== orders.length
                  ? `${filteredOrders.length} de ${orders.length} pedido${orders.length !== 1 ? 's' : ''}`
                  : `${orders.length} pedido${orders.length !== 1 ? 's' : ''}`}
                {' · '}{formatCurrency(totalShipping)} em fretes
                {' · '}{totalUnitsSold} {totalUnitsSold === 1 ? 'item' : 'itens'}
              </p>
            )}
          </div>
          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            <label className="group flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg bg-white/[0.045] px-3 transition-colors focus-within:bg-white/[0.07] focus-within:ring-1 focus-within:ring-primary/60 sm:w-72 sm:flex-none">
              <Search className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-focus-within:text-primary" aria-hidden="true" />
              <input
                className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
                placeholder="Buscar cliente, produto ou rastreio"
                aria-label="Buscar pedidos"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Limpar busca"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-text-secondary transition-colors hover:text-text-primary"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
            <RefreshButton
              onClick={() => void refreshOrders()}
              loading={refreshing}
              label="Atualizar"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="-mx-4 flex min-w-0 items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Período dos pedidos">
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

          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="Filtrar por etiqueta"
                className="group inline-flex h-8 items-center gap-2 rounded-md px-2.5 text-[13px] text-text-secondary outline-none transition-colors hover:bg-white/[0.06] hover:text-text-primary data-[state=open]:bg-white/[0.06] data-[state=open]:text-text-primary"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Etiqueta: {PRINT_FILTER_OPTIONS.find((option) => option.value === printFilter)?.label.toLowerCase()}</span>
                <ChevronDown className="h-3.5 w-3.5 transition-transform duration-150 group-data-[state=open]:rotate-180" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={4}
                className="z-[1000] min-w-[11rem] rounded-xl bg-surface-raised p-1 shadow-elevated ring-1 ring-white/[0.06]"
              >
                <DropdownMenu.RadioGroup
                  value={printFilter}
                  onValueChange={(value) => setPrintFilter(value as PrintFilter)}
                >
                  {PRINT_FILTER_OPTIONS.map((option) => (
                    <DropdownMenu.RadioItem
                      key={option.value}
                      value={option.value}
                      className="flex h-9 cursor-pointer select-none items-center justify-between gap-3 rounded-md px-2.5 text-sm text-text-primary outline-none data-[highlighted]:bg-white/[0.07]"
                    >
                      <span>{option.label}</span>
                      <span className="flex h-4 w-4 items-center justify-center text-primary">
                        <DropdownMenu.ItemIndicator>
                          <Check className="h-4 w-4" />
                        </DropdownMenu.ItemIndicator>
                      </span>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2">
            <DatePickerButton
              label="De"
              value={customStart}
              max={customEnd}
              rangeStart={customStart}
              rangeEnd={customEnd}
              onChange={setCustomStart}
            />
            <span className="text-text-muted" aria-hidden="true">→</span>
            <DatePickerButton
              label="Até"
              value={customEnd}
              min={customStart}
              max={toIsoDate(new Date())}
              rangeStart={customStart}
              rangeEnd={customEnd}
              onChange={setCustomEnd}
            />
          </div>
        )}

        {error && (
          <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        )}

        {/* Indicadores do período: números sem caixa */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
          <Kpi
            label="Total faturado"
            value={formatCurrency(totalRevenue)}
            helper={`${paidOrders.length} pago${paidOrders.length !== 1 ? 's' : ''} · ${formatCurrency(paidRevenue)}`}
          />
          <Kpi label="Pedidos" value={orders.length} helper="No período selecionado" />
          <Kpi label="Ticket médio" value={formatCurrency(avgTicket)} helper="Valor médio por pedido" />
          <Kpi label="Itens vendidos" value={totalItems} helper="Unidades no período" />
        </div>

        <div className="min-w-0">
          {refreshing ? (
            <div aria-label="Atualizando pedidos" aria-busy="true">
              {listHeader}
              {Array.from({ length: Math.min(Math.max(filteredOrders.length, 4), 7) }, (_, index) => (
                <div
                  key={`order-loading-${index}`}
                  className="flex items-center gap-3 border-b border-line py-4"
                  aria-hidden="true"
                >
                  <span className="flex flex-1 flex-col gap-2">
                    <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
                    <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
                  </span>
                  <span className="h-3.5 w-20 animate-pulse rounded bg-white/[0.06]" />
                </div>
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <p className="border-t border-line py-12 text-center text-sm text-text-secondary">
              {search ? 'Nenhum pedido encontrado para esta busca.' : 'Nenhum pedido encontrado no período.'}
            </p>
          ) : (
            <>
              {listHeader}
              <ul className="border-t border-line xl:border-t-0">
                {filteredOrders.map((order) => (
                  <OrderRow
                    key={order.sale_order_id}
                    order={order}
                    isPrinting={printingIds.has(order.sale_order_id)}
                    isToggling={togglingIds.has(order.sale_order_id)}
                    onPrint={() => handlePrint(order.sale_order_id)}
                    onTogglePrinted={() => handleTogglePrinted(order.sale_order_id, order.label_printed_at)}
                    onOpenDetail={() => setSelectedOrder(order)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      <OrderDetailDrawer order={selectedOrder} onClose={() => setSelectedOrder(null)} />
    </div>
  );
};

export default DashboardPage;
