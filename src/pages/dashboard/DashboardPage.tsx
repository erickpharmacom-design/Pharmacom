import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, Copy, Printer, RefreshCw, Search, X } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import StatusBadge from '@/components/ui/StatusBadge';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { getSalesOrders, getLabelUrl, toggleLabelPrinted, type SaleOrderRecord } from '@/services/orders.service';
import { getAccessToken } from '@/lib/api';

const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  orcamento: 'Orçamento',
  confirmado: 'Confirmado',
  pago: 'Pago',
  em_transito: 'Em trânsito',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado'
};

const STATUS_TONE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  draft: 'default',
  orcamento: 'warning',
  confirmado: 'info',
  pago: 'success',
  em_transito: 'info',
  finalizado: 'success',
  cancelado: 'danger'
};

const getMonthStart = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), 1);
};

const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

const formatDateRange = (start: Date, end: Date) => {
  const fmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
  return `${fmt.format(start)} – ${fmt.format(end)}`;
};

const formatDateOnly = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(
    new Date(iso.slice(0, 10) + 'T00:00:00')
  );

// ─── Date picker ──────────────────────────────────────────────────────────────

const MONTH_PT = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

const calDayIso = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const MiniCalendar = ({
  value, min, max, rangeStart, rangeEnd, onChange, onClose,
}: {
  value: string; min?: string; max?: string;
  rangeStart?: string; rangeEnd?: string;
  onChange: (iso: string) => void; onClose: () => void;
}) => {
  const seed = value ? new Date(value + 'T00:00:00') : new Date();
  const [year, setYear] = useState(seed.getFullYear());
  const [month, setMonth] = useState(seed.getMonth());

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (new Date(year, month, 1).getDay() + 6) % 7;

  const prev = () => { if (month === 0) { setYear(y => y - 1); setMonth(11); } else setMonth(m => m - 1); };
  const next = () => { if (month === 11) { setYear(y => y + 1); setMonth(0); } else setMonth(m => m + 1); };

  const cells: (number | null)[] = [
    ...Array(startOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const rs = rangeStart && rangeEnd && rangeStart <= rangeEnd ? rangeStart : undefined;
  const re = rangeStart && rangeEnd && rangeStart <= rangeEnd ? rangeEnd : undefined;

  return (
    <div className="w-[248px] select-none p-3.5">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={prev} className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5a7a9a] transition hover:bg-white/10 hover:text-white">
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="text-[13px] font-semibold capitalize text-white">
          {MONTH_PT[month]} {year}
        </span>
        <button type="button" onClick={next} className="flex h-7 w-7 items-center justify-center rounded-lg text-[#5a7a9a] transition hover:bg-white/10 hover:text-white">
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 text-center">
        {['S','T','Q','Q','S','S','D'].map((d, i) => (
          <span key={i} className="py-1 text-[10px] font-bold text-[#3a5a78]">{d}</span>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {cells.map((day, i) => {
          if (!day) return <span key={`e${i}`} className="h-8" />;
          const iso = calDayIso(year, month, day);
          const isSelected = iso === value;
          const isDisabled = Boolean((min && iso < min) || (max && iso > max));
          const inRange = rs && re ? iso > rs && iso < re : false;
          const isRangeStart = !isSelected && rs ? iso === rs : false;
          const isRangeEnd = !isSelected && re ? iso === re : false;

          return (
            <button
              key={day}
              type="button"
              disabled={isDisabled}
              onClick={() => { onChange(iso); onClose(); }}
              className={[
                'flex h-8 w-full items-center justify-center text-[13px] transition',
                isDisabled ? 'cursor-not-allowed text-[#253545]' :
                isSelected ? 'cursor-pointer rounded-lg bg-primary font-semibold text-white shadow-sm shadow-primary/30' :
                isRangeStart ? 'cursor-pointer rounded-l-lg bg-primary/20 text-[#9dd3fa]' :
                isRangeEnd ? 'cursor-pointer rounded-r-lg bg-primary/20 text-[#9dd3fa]' :
                inRange ? 'cursor-pointer bg-primary/10 text-[#b8d8f8]' :
                'cursor-pointer rounded-lg text-[#c0d4ec] hover:bg-white/10 hover:text-white',
              ].join(' ')}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const DatePickerButton = ({
  label, value, min, max, rangeStart, rangeEnd, onChange,
}: {
  label: string; value: string; min?: string; max?: string;
  rangeStart?: string; rangeEnd?: string;
  onChange: (iso: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const openPicker = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPos({ top: rect.bottom + 6, left: Math.min(rect.left, window.innerWidth - 264) });
    setOpen(true);
  };

  const display = value
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(value + 'T00:00:00'))
    : '—';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openPicker}
        className={[
          'flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition',
          open ? 'border-primary/50 bg-primary/10 text-[#9dd3fa]'
               : 'border-white/10 bg-white/[0.04] text-[#c8daf0] hover:border-white/20 hover:text-white',
        ].join(' ')}
      >
        <span className="font-medium text-[#4a6a88]">{label}</span>
        <span className="font-semibold">{display}</span>
        <ChevronDown className={['h-3 w-3 text-[#4a6a88] transition-transform duration-150', open ? 'rotate-180' : ''].join(' ')} />
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[998]" onClick={() => setOpen(false)} />
          <div
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-[999] rounded-xl border border-white/10 bg-[#0b1622] shadow-2xl shadow-black/70"
          >
            <MiniCalendar
              value={value} min={min} max={max}
              rangeStart={rangeStart} rangeEnd={rangeEnd}
              onChange={(iso) => { onChange(iso); setOpen(false); }}
              onClose={() => setOpen(false)}
            />
          </div>
        </>,
        document.body
      )}
    </>
  );
};

// ─── Date presets ─────────────────────────────────────────────────────────────

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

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
  { id: 'custom', label: 'Personalizado', getRange: () => ({ start: getMonthStart(), end: new Date() }) },
];

// ─── Order row ───────────────────────────────────────────────────────────────

const MAX_VISIBLE_PRODUCTS = 2;

interface OrderRowProps {
  order: SaleOrderRecord;
  isPrinting: boolean;
  isToggling: boolean;
  onPrint: () => void;
  onTogglePrinted: () => void;
}

const OrderRow = ({ order, isPrinting, isToggling, onPrint, onTogglePrinted }: OrderRowProps) => {
  const visibleProducts = order.products.slice(0, MAX_VISIBLE_PRODUCTS);
  const extraCount = Math.max(0, order.products.length - MAX_VISIBLE_PRODUCTS);
  const [copied, setCopied] = useState(false);
  const printed = !!order.label_printed_at;

  const copyTracking = () => {
    if (!order.order_tracking_code) return;
    navigator.clipboard.writeText(order.order_tracking_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      {/* Desktop */}
      <div className="hidden md:grid grid-cols-[minmax(130px,165px)_minmax(150px,1fr)_76px_60px_94px_76px_minmax(105px,132px)_80px] items-center gap-x-3 border-b border-white/5 px-5 py-3 last:border-b-0 transition-colors hover:bg-white/[0.018]">
        {/* Cliente */}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[#eaf2ff]">{order.client_name}</p>
          <p className="mt-0.5 text-[12px] text-text-secondary">{formatPhoneBR(order.client_phone)}</p>
        </div>

        {/* Produtos */}
        <div className="min-w-0 flex flex-wrap items-start gap-1">
          {visibleProducts.map((p, i) => (
            <span
              key={i}
              title={p.name}
              className="relative inline-flex h-[28px] w-[190px] items-center justify-center rounded-md border border-white/8 bg-white/[0.035] px-2 text-[11px] font-medium text-[#c8d8ed]"
            >
              <span className="min-w-0 max-w-[calc(100%-32px)] truncate">{p.name}</span>
              <span className="absolute right-1.5 shrink-0 rounded bg-white/10 px-1 text-[10px] font-bold text-[#7ec8f0]">×{p.quantity}</span>
            </span>
          ))}
          {extraCount > 0 && (
            <span className="inline-flex h-[28px] w-[120px] items-center justify-center rounded-md border border-white/8 bg-white/[0.02] px-2 text-[11px] text-text-secondary">
              +{extraCount} {extraCount === 1 ? 'produto' : 'produtos'}
            </span>
          )}
        </div>

        {/* Subtotal */}
        <p className="text-right text-[12px] tabular-nums text-[#b8cce0]">{formatCurrency(order.subtotal)}</p>

        {/* Frete */}
        <p className="text-right text-[12px] tabular-nums text-[#b8cce0]">{formatCurrency(order.shipping_value)}</p>

        {/* Total */}
        <p className="text-right text-sm font-bold tabular-nums text-white">{formatCurrency(order.total_amount)}</p>

        {/* Pago em */}
        <p className="text-right text-[12px] text-[#7a8fa8]">
          {order.paid_at ? formatDateOnly(order.paid_at) : '—'}
        </p>

        {/* Envio / Rastreio */}
        <div className="min-w-0">
          {order.order_tracking_code
            ? <span className="block truncate font-mono text-[12px] font-semibold text-[#7ec8f0]">{order.order_tracking_code}</span>
            : <span className="text-[12px] text-text-secondary/30">—</span>
          }
        </div>

        {/* Ações */}
        <div className="flex justify-end items-center gap-1">
          <button
            type="button"
            onClick={onPrint}
            disabled={isPrinting}
            title="Imprimir etiqueta"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-text-secondary transition hover:bg-white/10 hover:text-white disabled:opacity-40 active:scale-95"
          >
            <Printer className={`h-3.5 w-3.5 ${isPrinting ? 'animate-pulse' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onTogglePrinted}
            disabled={isToggling}
            title={printed ? 'Marcar como não impresso' : 'Marcar como impresso'}
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition disabled:opacity-40 active:scale-95 ${
              printed
                ? 'text-emerald-400 hover:bg-emerald-500/10'
                : 'text-text-secondary hover:bg-white/10 hover:text-white'
            }`}
          >
            {printed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
          </button>

          {order.order_tracking_code && (
            <button
              type="button"
              onClick={copyTracking}
              title="Copiar código de rastreio"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#4a9fd4] transition hover:bg-white/10 hover:text-[#a8d8f8] active:scale-95"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Mobile card */}
      <div className="border-b border-white/5 px-4 py-4 last:border-b-0 md:hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#eaf2ff]">{order.client_name}</p>
            <p className="text-[12px] text-text-secondary">{formatPhoneBR(order.client_phone)}</p>
          </div>
          <p className="shrink-0 text-sm font-bold tabular-nums text-white">{formatCurrency(order.total_amount)}</p>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1">
          {visibleProducts.map((p, i) => (
            <span
              key={i}
              title={p.name}
              className="relative inline-flex h-[26px] w-[160px] items-center justify-center rounded-md border border-white/8 bg-white/[0.035] px-2 text-[11px] text-[#c8d8ed]"
            >
              <span className="min-w-0 max-w-[calc(100%-32px)] truncate">{p.name}</span>
              <span className="absolute right-1.5 shrink-0 rounded bg-white/10 px-1 text-[10px] font-bold text-[#7ec8f0]">×{p.quantity}</span>
            </span>
          ))}
          {extraCount > 0 && (
            <span className="inline-flex h-[26px] w-[110px] items-center justify-center rounded-md border border-white/8 bg-white/[0.02] px-2 text-[11px] text-text-secondary">
              +{extraCount} {extraCount === 1 ? 'produto' : 'produtos'}
            </span>
          )}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-[11px]">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary/50">Subtotal</p>
            <p className="tabular-nums text-[#b8cce0]">{formatCurrency(order.subtotal)}</p>
          </div>
          {order.shipping_value > 0 && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary/50">Frete</p>
              <p className="tabular-nums text-[#b8cce0]">{formatCurrency(order.shipping_value)}</p>
            </div>
          )}
          {order.paid_at && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary/50">Pago em</p>
              <p className="text-[#7a8fa8]">{formatDateOnly(order.paid_at)}</p>
            </div>
          )}
          {order.order_tracking_code && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-text-secondary/50">Rastreio</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="font-mono font-semibold text-[#7ec8f0]">{order.order_tracking_code}</span>
                <button
                  type="button"
                  onClick={copyTracking}
                  title="Copiar código de rastreio"
                  className="flex items-center justify-center rounded p-0.5 text-[#4a9fd4] transition hover:bg-white/10 active:scale-95"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                </button>
              </div>
            </div>
          )}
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

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orders, setOrders] = useState<SaleOrderRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [printFilter, setPrintFilter] = useState<'all' | 'printed' | 'not_printed'>('all');
  const [printingIds, setPrintingIds] = useState<Set<number>>(new Set());
  const [togglingIds, setTogglingIds] = useState<Set<number>>(new Set());
  const loadingRef = useRef(false);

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
        setError(err instanceof Error ? err.message : 'Falha ao carregar vendas.');
      } finally {
        setLoading(false);
        setRefreshing(false);
        loadingRef.current = false;
      }
    },
    [startDate, endDate]
  );

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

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

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const filteredOrders = useMemo(() => {
    let result = search.trim()
      ? orders.filter((o) => {
          const t = norm(search);
          return (
            norm(o.client_name).includes(t) ||
            o.client_phone.includes(search.replace(/\D/g, '')) ||
            (o.order_tracking_code ?? '').toLowerCase().includes(t) ||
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
    <button
      type="button"
      onClick={() => void loadOrders({ silent: true })}
      disabled={refreshing}
      className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-medium text-text-secondary transition hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
    >
      {refreshing ? <ButtonSpinner className="text-text-secondary" /> : <RefreshCw className="h-3.5 w-3.5" />}
      Atualizar
    </button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Início" description={`Vendas · ${dateRangeLabel}`} compact action={refreshAction} />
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
        compact
        action={refreshAction}
      />

      {error && (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <StatCard
          label="Total faturado"
          value={formatCurrency(totalRevenue)}
          tone="positive"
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

      {/* Orders list */}
      <section className="card-surface overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-white/10 px-5 py-4">
          {/* Title + search */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-white sm:text-lg">Pedidos do período</h2>
              {orders.length > 0 && (
                <p className="mt-0.5 text-[12px] text-text-secondary">
                  {filteredOrders.length !== orders.length
                    ? `${filteredOrders.length} de ${orders.length} pedido${orders.length !== 1 ? 's' : ''} · `
                    : `${orders.length} pago${orders.length !== 1 ? 's' : ''} · `}
                  <span>{formatCurrency(totalShipping)} em fretes</span>
                  <span className="mx-1 text-white/20">·</span>
                  <span>{totalUnitsSold} {totalUnitsSold === 1 ? 'item' : 'itens'} vendido{totalUnitsSold !== 1 ? 's' : ''}</span>
                </p>
              )}
            </div>
            <div className="group flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 transition-colors focus-within:border-primary/45 sm:w-64">
              <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary/80 transition-colors group-focus-within:text-primary" />
              <input
                className="min-w-0 flex-1 bg-transparent text-sm text-[#eef5ff] outline-none placeholder:text-text-secondary/60"
                placeholder="Buscar cliente, produto, rastreio..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} className="shrink-0 text-text-secondary transition-colors hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Date presets */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDatePreset(preset.id)}
                className={[
                  'shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition',
                  datePreset === preset.id
                    ? 'border-primary/40 bg-primary/15 text-[#9dd3fa]'
                    : 'border-white/10 bg-white/[0.04] text-text-secondary hover:border-white/20 hover:text-white',
                ].join(' ')}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Print filter */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-text-secondary">Impressão:</span>
            {(['all', 'not_printed', 'printed'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setPrintFilter(f)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  printFilter === f
                    ? f === 'printed'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                      : 'border-primary/40 bg-primary/15 text-[#9dd3fa]'
                    : 'border-white/10 bg-white/[0.04] text-text-secondary hover:border-white/20 hover:text-white'
                }`}
              >
                {{ all: 'Todos', not_printed: 'Não impresso', printed: 'Impresso' }[f]}
              </button>
            ))}
          </div>

          {/* Custom date range inputs */}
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

        {filteredOrders.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-text-secondary">
            {search ? 'Nenhum pedido encontrado para esta busca.' : 'Nenhum pedido encontrado no período.'}
          </p>
        ) : (
          <>
            <div className="hidden md:grid grid-cols-[minmax(130px,165px)_minmax(150px,1fr)_76px_60px_94px_76px_minmax(105px,132px)_80px] gap-x-3 border-b border-white/5 bg-white/[0.012] px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.07em] text-text-secondary/50">
              <span>Cliente</span>
              <span>Produtos</span>
              <span className="text-right">Subtotal</span>
              <span className="text-right">Frete</span>
              <span className="text-right">Total</span>
              <span className="text-right">Pago em</span>
              <span>Envio / Rastreio</span>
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
              />
            ))}
          </>
        )}
      </section>
    </div>
  );
};

export default DashboardPage;
