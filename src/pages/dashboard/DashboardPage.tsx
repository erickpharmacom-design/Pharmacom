import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, Copy, Printer, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { getSalesOrders, getLabelUrl, toggleLabelPrinted, type SaleOrderRecord } from '@/services/orders.service';
import { getAccessToken } from '@/lib/api';
import SalesScoreboard from './SalesScoreboard';
import CrmIndicators from './CrmIndicators';

const PAYMENT_LABEL: Record<string, string> = {
  pix: 'PIX',
  credit_card: 'Cartão',
  boleto: 'Boleto',
};

const TRACKING_STATUS_LABEL: Record<string, string> = {
  pending: 'Aguardando liberação',
  released: 'Frete liberado',
  generated: 'Etiqueta gerada',
  posted: 'Postado',
  received: 'Em trânsito',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
  undelivered: 'Não entregue',
  suspended: 'Suspenso',
  paused: 'Pausado',
};

const TRACKING_STATUS_STYLE: Record<string, string> = {
  pending:     'bg-amber-500/10 text-amber-300/80 ring-amber-500/20',
  released:    'bg-blue-500/10 text-blue-300/80 ring-blue-500/20',
  generated:   'bg-violet-500/10 text-violet-300/80 ring-violet-500/20',
  posted:      'bg-orange-500/10 text-orange-300/80 ring-orange-500/20',
  received:    'bg-sky-500/10 text-sky-300/80 ring-sky-500/20',
  delivered:   'bg-emerald-500/10 text-emerald-300/80 ring-emerald-500/20',
  cancelled:   'bg-rose-500/10 text-rose-300/80 ring-rose-500/20',
  canceled:    'bg-rose-500/10 text-rose-300/80 ring-rose-500/20',
  undelivered: 'bg-rose-500/10 text-rose-300/80 ring-rose-500/20',
  suspended:   'bg-yellow-500/10 text-yellow-300/80 ring-yellow-500/20',
  paused:      'bg-slate-500/10 text-slate-300/70 ring-slate-500/20',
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
  { id: 'custom', label: 'Período', getRange: () => ({ start: getMonthStart(), end: new Date() }) },
];

// ─── Order row ────────────────────────────────────────────────────────────────

interface OrderRowProps {
  order: SaleOrderRecord;
  isPrinting: boolean;
  isToggling: boolean;
  onPrint: () => void;
  onTogglePrinted: () => void;
}

const OrderRow = ({ order, isPrinting, isToggling, onPrint, onTogglePrinted }: OrderRowProps) => {
  const firstProduct = order.products[0];
  const extraCount = Math.max(0, order.products.length - 1);
  const [copied, setCopied] = useState(false);
  const printed = !!order.label_printed_at;

  const copyTracking = () => {
    if (!order.order_tracking_code) return;
    navigator.clipboard.writeText(order.order_tracking_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const hasBreakdown = order.shipping_value > 0 || order.payment_fee_value > 0;

  return (
    <>
      {/* Desktop */}
      <div className="hidden md:grid grid-cols-[minmax(148px,190px)_1fr_112px_76px_minmax(118px,150px)_60px] items-start gap-x-4 border-b border-white/[0.04] px-5 py-3 last:border-b-0 transition-colors hover:bg-white/[0.015]">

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
            {formatCurrency(order.total_amount)}
          </p>
          {hasBreakdown && (
            <p className="mt-0.5 text-[10px] tabular-nums text-text-secondary/40">
              {formatCurrency(order.subtotal)} + {formatCurrency(order.shipping_value)}
            </p>
          )}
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
            <span className="text-[12px] text-text-secondary/20">—</span>
          )}
          {order.order_tracking_status && (
            <span className={`mt-1 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${TRACKING_STATUS_STYLE[order.order_tracking_status] ?? 'bg-white/5 text-text-secondary/60 ring-white/10'}`}>
              {TRACKING_STATUS_LABEL[order.order_tracking_status] ?? order.order_tracking_status}
            </span>
          )}
        </div>

        {/* Ações */}
        <div className="flex items-center justify-end gap-0.5 pt-px">
          <button
            type="button"
            onClick={onPrint}
            disabled={isPrinting}
            title="Imprimir etiqueta"
            className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-30 active:scale-95"
          >
            <Printer className={`h-3.5 w-3.5 ${isPrinting ? 'animate-pulse' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onTogglePrinted}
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
      <div className="border-b border-white/[0.04] px-4 py-3.5 last:border-b-0 md:hidden">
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
            <p className="text-[14px] font-semibold tabular-nums text-white">
              {formatCurrency(order.total_amount)}
            </p>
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

        <div className="mt-2.5 flex items-center justify-between">
          {order.order_tracking_code ? (
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] font-medium text-[#5a9ec8]">
                  {order.order_tracking_code}
                </span>
                <button
                  type="button"
                  onClick={copyTracking}
                  className="text-[#3a6a8a] transition hover:text-[#8ac8f0] active:scale-95"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                </button>
              </div>
              {order.order_tracking_status && (
                <p className="mt-0.5 text-[10px] text-text-secondary/45">
                  {TRACKING_STATUS_LABEL[order.order_tracking_status] ?? order.order_tracking_status}
                </p>
              )}
            </div>
          ) : <span />}

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onPrint}
              disabled={isPrinting}
              title="Imprimir etiqueta"
              className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white disabled:opacity-30"
            >
              <Printer className={`h-3.5 w-3.5 ${isPrinting ? 'animate-pulse' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onTogglePrinted}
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

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const filteredOrders = useMemo(() => {
    let result = search.trim()
      ? orders.filter((o) => {
          const t = norm(search);
          return (
            norm(o.client_name ?? '').includes(t) ||
            (o.client_phone ?? '').includes(search.replace(/\D/g, '')) ||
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
      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-transparent px-3 py-1.5 text-[11px] font-medium text-text-secondary/60 transition hover:border-white/[0.15] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
    >
      {refreshing ? <ButtonSpinner className="text-text-secondary" /> : <RefreshCw className="h-3 w-3" />}
      Atualizar
    </button>
  );

  if (loading) {
    return (
      <div className="space-y-5 lg:space-y-6">
        <PageHeader title="Início" description={`Vendas · ${dateRangeLabel}`} compact action={refreshAction} />
        <SalesScoreboard />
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
        compact
        action={refreshAction}
      />

      <SalesScoreboard />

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
            <div className="group flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-1.5 transition focus-within:border-primary/35 sm:w-52">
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
          </div>

          {/* Row 2: date segments + print filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex gap-0 overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5">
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

            <select
              value={printFilter}
              onChange={(e) => setPrintFilter(e.target.value as typeof printFilter)}
              className="cursor-pointer rounded-lg border border-white/[0.07] bg-[#0c1825] px-2.5 py-[6px] text-[11px] text-text-secondary/60 outline-none transition hover:border-white/[0.13] hover:text-white focus:border-primary/35"
            >
              <option value="all">Todos</option>
              <option value="not_printed">Não impresso</option>
              <option value="printed">Impresso</option>
            </select>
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

        {filteredOrders.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-text-secondary/45">
            {search ? 'Nenhum pedido encontrado para esta busca.' : 'Nenhum pedido encontrado no período.'}
          </p>
        ) : (
          <>
            {/* Table header */}
            <div className="hidden md:grid grid-cols-[minmax(148px,190px)_1fr_112px_76px_minmax(118px,150px)_60px] gap-x-4 border-b border-white/[0.04] px-5 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/30">
              <span>Cliente</span>
              <span>Produtos</span>
              <span className="text-right">Total</span>
              <span className="text-right">Data</span>
              <span>Rastreio</span>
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
