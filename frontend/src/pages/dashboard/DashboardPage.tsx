import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Check, CheckCircle2, ChevronDown, Circle, Copy, Printer, Search, ShieldCheck, UserRoundCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import RefreshButton from '@/components/ui/RefreshButton';
import { DatePickerButton, toIsoDate, formatDateRange } from '@/components/ui/DateRangePicker';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { useQueryClient } from '@tanstack/react-query';
import { getLabelUrl, toggleLabelPrinted, type SaleOrderRecord } from '@/services/orders.service';
import RetryLabelButton from '@/components/orders/RetryLabelButton';
import MelhorEnvioBalanceCard from './MelhorEnvioBalanceCard';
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

// ─── Order row ────────────────────────────────────────────────────────────────

interface OrderRowProps {
  order: SaleOrderRecord;
  isPrinting: boolean;
  isToggling: boolean;
  onPrint: () => void;
  onTogglePrinted: () => void;
  onOpenDetail: () => void;
}

const OrderRow = ({ order, isPrinting, isToggling, onPrint, onTogglePrinted, onOpenDetail }: OrderRowProps) => {
  const firstProduct = order.products[0];
  const extraCount = Math.max(0, order.products.length - 1);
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

  return (
    <>
      {/* Desktop */}
      <div
        onClick={onOpenDetail}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpenDetail();
          }
        }}
        className="hidden cursor-pointer md:grid grid-cols-[minmax(140px,180px)_minmax(180px,1fr)_96px_88px_108px_76px_minmax(116px,145px)_60px] items-start gap-x-3 border-b border-white/[0.04] px-5 py-3 last:border-b-0 transition-colors hover:bg-white/[0.015]"
      >

        {/* Cliente */}
        <div className="min-w-0 pt-px">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-[13px] font-medium text-[#dce8f8]">{order.client_name}</p>
            {order.include_insurance && (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" aria-label="Com seguro" />
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-text-secondary/55">{formatPhoneBR(order.client_phone)}</p>
        </div>

        {/* Produtos */}
        <div className="min-w-0 pt-px">
          {order.products.length > 0 ? (
            <div className="space-y-0.5">
              {order.products.map((product, i) => (
                <p key={i} className="truncate text-[13px] leading-snug text-[#c4d6ec]">
                  {product.brand && (
                    <span>[ {product.brand} ] - </span>
                  )}
                  <span>{product.name}</span>
                  {product.quantity > 1 && (
                    <span className="ml-1.5 text-[11px] text-text-secondary/50">×{product.quantity}</span>
                  )}
                </p>
              ))}
            </div>
          ) : (
            <span className="text-[13px] text-text-secondary/30">—</span>
          )}
        </div>

        {/* Total */}
        <div className="pt-px text-right">
          <p className="text-[14px] font-semibold tabular-nums text-white">
            {formatCurrency(order.subtotal)}
          </p>
          {hasAdditions && (
            <div className="mt-0.5 space-y-0.5 text-[10px] tabular-nums text-text-secondary/45">
              {order.shipping_value > 0 && <p title="Frete">+ {formatCurrency(order.shipping_value)}</p>}
              {order.insurance_value > 0 && <p title="Seguro">+ {formatCurrency(order.insurance_value)}</p>}
              {order.payment_fee_value > 0 && <p title="Taxa de pagamento">+ {formatCurrency(order.payment_fee_value)}</p>}
            </div>
          )}
        </div>

        {/* Desconto */}
        <div className="pt-px text-right">
          <p className={`text-[14px] font-semibold tabular-nums ${order.discount > 0 ? 'text-violet-300' : 'text-text-secondary/35'}`}>
            {order.discount > 0 ? `− ${formatCurrency(order.discount)}` : formatCurrency(0)}
          </p>
        </div>

        {/* Valor final */}
        <div className="pt-px text-right">
          <p className="text-[14px] font-bold tabular-nums text-primary">
            {formatCurrency(finalAmount)}
          </p>
        </div>

        {/* Data + Pagamento */}
        <div className="pt-px text-right">
          <p className="text-[12px] text-[#6a8099]">
            {order.paid_at ? formatDateOnly(order.paid_at) : '—'}
          </p>
          <p className="mt-0.5 text-[10px] text-text-secondary/40">
            {PAYMENT_LABEL[order.payment_type] ?? order.payment_type}
          </p>
        </div>

        {/* Rastreio */}
        <div className="min-w-0 pt-px">
          {order.order_tracking_code ? (
            <div className="flex items-center gap-1.5">
              <span className="truncate font-mono text-[11px] font-medium text-[#5a9ec8]">
                {order.order_tracking_code}
              </span>
              <button
                type="button"
                onClick={copyTracking}
                title="Copiar código"
                className="shrink-0 text-[#3a6a8a] transition hover:text-[#8ac8f0] active:scale-95"
              >
                {copied
                  ? <Check className="h-3 w-3 text-emerald-400" />
                  : <Copy className="h-3 w-3" />}
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              {(order.shipping_value ?? 0) > 0 || order.order_tracking_status ? (
                <p className="text-[11px] font-medium text-text-secondary/45">Frete (Melhor Envio)</p>
              ) : (
                <p className="text-[11px] font-medium text-text-secondary/45">Entrega presencial</p>
              )}
              <span className="text-[12px] text-text-secondary/20">—</span>
            </div>
          )}
          {order.order_tracking_status && (() => {
            const statusInfo = getTrackingStatusInfo(order.order_tracking_status);
            return (
              <span className={`mt-1 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${statusInfo.style}`}>
                {statusInfo.label}
              </span>
            );
          })()}
          <div
            className="mt-1.5 flex min-w-0 items-center gap-1.5 border-t border-white/[0.05] pt-1.5"
            title={`Vendedor responsável: ${order.seller_name ?? 'Não informado'}`}
          >
            <UserRoundCheck className="h-3 w-3 shrink-0 text-sky-300/55" aria-hidden="true" />
            <span className="truncate text-[10px] font-medium text-sky-100/60">
              {order.seller_name ?? 'Não informado'}
            </span>
          </div>
        </div>

        {/* Ações */}
        <div className="flex items-center justify-end gap-0.5 pt-px">
          <RetryLabelButton
            order={order}
            className="flex h-7 w-7 items-center justify-center rounded-md text-amber-300/80 transition hover:bg-amber-500/[0.08] hover:text-amber-200 disabled:opacity-30 active:scale-95"
          />
          <button
            type="button"
            onClick={handlePrintClick}
            disabled={isPrinting}
            title="Imprimir etiqueta"
            className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-30 active:scale-95"
          >
            <Printer className={`h-3.5 w-3.5 ${isPrinting ? 'animate-pulse' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleTogglePrintedClick}
            disabled={isToggling}
            title={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-30 active:scale-95 ${
              printed
                ? 'text-emerald-400/70 hover:bg-emerald-500/[0.07]'
                : 'text-text-secondary/50 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            {printed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Mobile card */}
      <div
        onClick={onOpenDetail}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpenDetail();
          }
        }}
        className="cursor-pointer border-b border-white/[0.04] px-4 py-3.5 last:border-b-0 md:hidden"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[13px] font-medium text-[#dce8f8]">{order.client_name}</p>
              {order.include_insurance && (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" aria-label="Com seguro" />
              )}
            </div>
            <p className="text-[11px] text-text-secondary/55">{formatPhoneBR(order.client_phone)}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="mt-0.5 text-[10px] text-text-secondary/40">
              {order.paid_at ? formatDateOnly(order.paid_at) : '—'}
            </p>
          </div>
        </div>

        {order.products.length > 0 && (
          <div className="mt-2 space-y-0.5">
            {order.products.map((product, i) => (
              <p key={i} className="truncate text-[12px] leading-snug text-[#b4c8e0]">
                {product.brand && (
                  <span>[ {product.brand} ] - </span>
                )}
                {product.name}
                {product.quantity > 1 && (
                  <span className="ml-1 text-text-secondary/50">×{product.quantity}</span>
                )}
              </p>
            ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-white/[0.05] bg-white/[0.015] p-2.5">
          <div className="min-w-0">
            <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">Total</p>
            <p className="mt-1 text-[12px] font-semibold tabular-nums text-white">{formatCurrency(order.subtotal)}</p>
            {hasAdditions && (
              <div className="mt-0.5 text-[9px] tabular-nums text-text-secondary/45">
                {order.shipping_value > 0 && <p>+ {formatCurrency(order.shipping_value)}</p>}
                {order.insurance_value > 0 && <p>+ {formatCurrency(order.insurance_value)}</p>}
                {order.payment_fee_value > 0 && <p>+ {formatCurrency(order.payment_fee_value)}</p>}
              </div>
            )}
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">Desconto</p>
            <p className={`mt-1 text-[12px] font-semibold tabular-nums ${order.discount > 0 ? 'text-violet-300' : 'text-text-secondary/35'}`}>
              {order.discount > 0 ? `− ${formatCurrency(order.discount)}` : formatCurrency(0)}
            </p>
          </div>
          <div className="min-w-0 text-right">
            <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">Valor final</p>
            <p className="mt-1 text-[12px] font-bold tabular-nums text-primary">{formatCurrency(finalAmount)}</p>
          </div>
        </div>

        <div className="mt-2.5 flex items-end justify-between gap-3">
          <div className="min-w-0">
            {order.order_tracking_code && (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] font-medium text-[#5a9ec8]">
                    {order.order_tracking_code}
                  </span>
                  <button
                    type="button"
                    onClick={copyTracking}
                    className="text-[#3a6a8a] transition hover:text-[#8ac8f0] active:scale-95"
                    aria-label="Copiar código de rastreio"
                  >
                    {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  </button>
                </div>
                {order.order_tracking_status && (() => {
                  const statusInfo = getTrackingStatusInfo(order.order_tracking_status);
                  return (
                    <span className={`mt-0.5 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${statusInfo.style}`}>
                      {statusInfo.label}
                    </span>
                  );
                })()}
              </>
            )}
            <div
              className={`${order.order_tracking_code ? 'mt-1.5' : ''} flex min-w-0 items-center gap-1.5`}
              title={`Vendedor responsável: ${order.seller_name ?? 'Não informado'}`}
            >
              <UserRoundCheck className="h-3.5 w-3.5 shrink-0 text-sky-300/60" aria-hidden="true" />
              <p className="truncate text-[11px] font-medium text-sky-100/65">
                <span className="text-text-secondary/45">Vendedor: </span>
                {order.seller_name ?? 'Não informado'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5">
            <RetryLabelButton
              order={order}
              className="flex h-7 w-7 items-center justify-center rounded-md text-amber-300/80 transition hover:bg-amber-500/[0.08] hover:text-amber-200 disabled:opacity-30 active:scale-95"
            />
            <button
              type="button"
              onClick={handlePrintClick}
              disabled={isPrinting}
              title="Imprimir etiqueta"
              className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-30"
            >
              <Printer className={`h-3.5 w-3.5 ${isPrinting ? 'animate-pulse' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleTogglePrintedClick}
              disabled={isToggling}
              title={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
              className={`flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-30 ${
                printed ? 'text-emerald-400/70' : 'text-text-secondary/50 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {printed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

// ─── Dashboard page ───────────────────────────────────────────────────────────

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

  const refreshAction = (
    <RefreshButton
      onClick={() => void refreshOrders()}
      loading={refreshing}
      label="Atualizar"
      compact
    />
  );

  if (loading) {
    return (
      <div className="space-y-5 lg:space-y-6">
        <PageHeader title="Início" description={`Vendas · ${dateRangeLabel}`} action={<MelhorEnvioBalanceCard />} compact />
        <SalesScoreboard />
        <TopSellersCard />
        <AthletePerformanceSection />
        <CrmIndicators />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando dashboard..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-5 lg:space-y-6">
      <PageHeader
        title="Início"
        description={`Vendas de ${dateRangeLabel}`}
        action={<MelhorEnvioBalanceCard />}
        compact
      />

      <SalesScoreboard />

      <TopSellersCard />

      <AthletePerformanceSection />

      <CrmIndicators />

      {error && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/[0.07] px-4 py-3 text-sm text-rose-200/90">
          {error}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <StatCard
          label="Total faturado"
          value={formatCurrency(totalRevenue)}
          helper={`${paidOrders.length} pago${paidOrders.length !== 1 ? 's' : ''} · ${formatCurrency(paidRevenue)}`}
          mobileCompact
        />
        <StatCard
          label="Pedidos"
          value={orders.length}
          helper="No período selecionado"
          mobileCompact
        />
        <StatCard
          label="Ticket médio"
          value={formatCurrency(avgTicket)}
          helper="Valor médio por pedido"
          mobileCompact
        />
        <StatCard
          label="Itens vendidos"
          value={totalItems}
          helper="Unidades no período"
          mobileCompact
        />
      </div>

      {/* Orders section */}
      <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">

        {/* Controls */}
        <div className="border-b border-white/[0.05] px-5 py-4 space-y-3">

          {/* Row 1: title + search */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-white">Pedidos do período</h2>
              {orders.length > 0 && (
                <p className="mt-0.5 text-[11px] text-text-secondary/55">
                  {filteredOrders.length !== orders.length
                    ? `${filteredOrders.length} de ${orders.length} pedido${orders.length !== 1 ? 's' : ''}`
                    : `${orders.length} pedido${orders.length !== 1 ? 's' : ''}`}
                  {' · '}{formatCurrency(totalShipping)} em fretes
                  {' · '}{totalUnitsSold} {totalUnitsSold === 1 ? 'item' : 'itens'}
                </p>
              )}
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-1.5 transition focus-within:border-primary/35 sm:w-52">
                <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary/45 transition group-focus-within:text-primary" />
                <input
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-[#eef5ff] outline-none placeholder:text-text-secondary/35"
                  placeholder="Buscar..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button type="button" onClick={() => setSearch('')} className="shrink-0 text-text-secondary/45 transition hover:text-white">
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {refreshAction}
            </div>
          </div>

          {/* Row 2: date segments + print filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="max-w-full overflow-x-auto overscroll-x-contain">
              <div className="flex w-max gap-0 rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5">
              {DATE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setDatePreset(preset.id)}
                  className={`whitespace-nowrap rounded-[5px] px-2.5 py-[5px] text-[11px] font-medium transition ${
                    datePreset === preset.id
                      ? 'bg-white/[0.09] text-white shadow-sm'
                      : 'text-text-secondary/55 hover:text-white/80'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              </div>
            </div>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="group inline-flex min-w-[136px] items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0c1825] px-3 py-[6px] text-[11px] text-text-secondary/65 outline-none transition hover:border-white/[0.15] hover:bg-white/[0.04] hover:text-white data-[state=open]:border-primary/30 data-[state=open]:bg-white/[0.05] data-[state=open]:text-white"
                >
                  <span>{PRINT_FILTER_OPTIONS.find((option) => option.value === printFilter)?.label}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-text-secondary/45 transition-transform duration-150 group-data-[state=open]:rotate-180" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="start"
                  sideOffset={6}
                  className="z-[1000] min-w-[160px] overflow-hidden rounded-xl border border-white/[0.1] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/60"
                >
                  <DropdownMenu.RadioGroup
                    value={printFilter}
                    onValueChange={(value) => setPrintFilter(value as PrintFilter)}
                  >
                    {PRINT_FILTER_OPTIONS.map((option) => (
                      <DropdownMenu.RadioItem
                        key={option.value}
                        value={option.value}
                        className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[12px] text-[#9db2c8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/10 data-[state=checked]:text-[#9dd3fa]"
                      >
                        <span>{option.label}</span>
                        <span className="flex h-4 w-4 items-center justify-center">
                          <DropdownMenu.ItemIndicator>
                            <Check className="h-3.5 w-3.5" />
                          </DropdownMenu.ItemIndicator>
                        </span>
                      </DropdownMenu.RadioItem>
                    ))}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>

          {/* Custom date range */}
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
              <span className="text-[#2a4a68]">→</span>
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
        </div>

        {refreshing ? (
          <div aria-label="Atualizando pedidos" aria-busy="true">
            <div className="hidden md:grid grid-cols-[minmax(140px,180px)_minmax(180px,1fr)_96px_88px_108px_76px_minmax(116px,145px)_60px] gap-x-3 border-b border-white/[0.04] px-5 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/30">
              <span>Cliente</span>
              <span>Produtos</span>
              <span className="text-right">Total</span>
              <span className="text-right">Desconto</span>
              <span className="text-right">Valor final</span>
              <span className="text-right">Data</span>
              <span>Entrega / vendedor</span>
              <span />
            </div>
            {Array.from({ length: Math.min(Math.max(filteredOrders.length, 4), 7) }, (_, index) => (
              <div
                key={`order-loading-${index}`}
                className="grid animate-pulse grid-cols-2 gap-3 border-b border-white/[0.04] px-5 py-4 md:grid-cols-[minmax(140px,180px)_minmax(180px,1fr)_96px_88px_108px_76px_minmax(116px,145px)_60px] md:gap-x-3"
                aria-hidden="true"
              >
                {Array.from({ length: 8 }, (_, cellIndex) => (
                  <span
                    key={cellIndex}
                    className={`h-3 rounded-full bg-white/[0.07] ${cellIndex % 3 === 0 ? 'w-3/5' : 'w-4/5'}`}
                  />
                ))}
              </div>
            ))}
          </div>
        ) : filteredOrders.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-text-secondary/45">
            {search ? 'Nenhum pedido encontrado para esta busca.' : 'Nenhum pedido encontrado no período.'}
          </p>
        ) : (
          <>
            {/* Table header */}
            <div className="hidden md:grid grid-cols-[minmax(140px,180px)_minmax(180px,1fr)_96px_88px_108px_76px_minmax(116px,145px)_60px] gap-x-3 border-b border-white/[0.04] px-5 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/30">
              <span>Cliente</span>
              <span>Produtos</span>
              <span className="text-right">Total</span>
              <span className="text-right">Desconto</span>
              <span className="text-right">Valor final</span>
              <span className="text-right">Data</span>
              <span>Entrega / vendedor</span>
              <span />
            </div>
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
          </>
        )}
      </section>

      <OrderDetailDrawer order={selectedOrder} onClose={() => setSelectedOrder(null)} />
    </div>
  );
};

export default DashboardPage;
