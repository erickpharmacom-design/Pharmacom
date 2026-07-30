import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, Trophy } from 'lucide-react';
import {
  DatePickerButton,
  formatDateRange,
  toIsoDate,
} from '@/components/ui/DateRangePicker';
import {
  getSellersReport,
  type SellerReportRecord,
} from '@/services/sellers-report.service';
import { formatCurrency } from '@/utils/format';

const rankStyle = [
  'border-amber-200/50 bg-gradient-to-br from-amber-200/30 via-amber-400/20 to-amber-700/20 text-amber-100 shadow-[0_0_16px_rgba(251,191,36,0.16)] ring-1 ring-inset ring-amber-100/10',
  'border-slate-200/40 bg-gradient-to-br from-slate-100/25 via-slate-300/15 to-slate-600/20 text-slate-100 shadow-[0_0_16px_rgba(203,213,225,0.12)] ring-1 ring-inset ring-white/10',
  'border-orange-300/40 bg-gradient-to-br from-orange-200/25 via-orange-500/15 to-orange-900/20 text-orange-100 shadow-[0_0_16px_rgba(249,115,22,0.12)] ring-1 ring-inset ring-orange-100/10',
];

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

const DATE_PRESETS: {
  id: DatePreset;
  label: string;
  getRange: () => { start: Date; end: Date };
}[] = [
  {
    id: 'today',
    label: 'Hoje',
    getRange: () => {
      const date = new Date();
      return { start: date, end: date };
    },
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
      const date = new Date();
      return {
        start: new Date(date.getFullYear(), date.getMonth(), 1),
        end: date,
      };
    },
  },
  {
    id: 'last_month',
    label: 'Mês passado',
    getRange: () => {
      const date = new Date();
      return {
        start: new Date(date.getFullYear(), date.getMonth() - 1, 1),
        end: new Date(date.getFullYear(), date.getMonth(), 0),
      };
    },
  },
  {
    id: 'custom',
    label: 'Período',
    getRange: () => {
      const date = new Date();
      return {
        start: new Date(date.getFullYear(), date.getMonth(), 1),
        end: date,
      };
    },
  },
];

const TopSellersCard = () => {
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [customStart, setCustomStart] = useState(
    toIsoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  );
  const [customEnd, setCustomEnd] = useState(toIsoDate(new Date()));
  const [collapsed, setCollapsed] = useState(true);
  const [sellers, setSellers] = useState<SellerReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const { startDate, endDate } = useMemo(() => {
    if (datePreset === 'custom') {
      return { startDate: customStart, endDate: customEnd };
    }

    const range = DATE_PRESETS.find((preset) => preset.id === datePreset)!.getRange();
    return {
      startDate: toIsoDate(range.start),
      endDate: toIsoDate(range.end),
    };
  }, [customEnd, customStart, datePreset]);

  const periodLabel = useMemo(() => {
    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);

    return startDate === endDate
      ? new Intl.DateTimeFormat('pt-BR', {
          day: '2-digit',
          month: 'short',
        }).format(start)
      : formatDateRange(start, end);
  }, [endDate, startDate]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void getSellersReport({ startDate, endDate, signal: controller.signal })
      .then((report) => setSellers(report.sellers.slice(0, 3)))
      .catch((loadError) => {
        if (controller.signal.aborted) return;
        setSellers([]);
        setError(loadError instanceof Error ? loadError.message : 'Falha ao carregar os vendedores.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [endDate, reloadKey, startDate]);

  if (collapsed) {
    const leadingSeller = sellers[0];

    return (
      <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expandir performance por vendedores"
          className="flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left transition hover:bg-white/[0.02]"
        >
          <span className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-300/70" />
            <span className="text-[13px] font-semibold text-white/90">Performance por vendedores</span>
          </span>
          <span className="text-[10px] text-text-secondary/45">{periodLabel}</span>
          {!loading && !error && leadingSeller ? (
            <span className="hidden text-[11px] text-text-secondary/55 sm:inline">
              Líder: <span className="font-semibold text-white/85">{leadingSeller.sellerName}</span>
              {' · '}
              <span className="tabular-nums text-amber-100/90">{formatCurrency(leadingSeller.revenue)}</span>
            </span>
          ) : null}
          <span className="ml-auto flex items-center gap-1 text-[10px] text-text-secondary/45">
            <span className="hidden sm:inline">expandir</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">
      <div className="flex flex-col gap-3 border-b border-white/[0.05] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-300/70" />
            <h2 className="text-[15px] font-semibold text-white">Performance por vendedores</h2>
          </div>
          <p className="mt-1 text-[10px] text-text-secondary/40">{periodLabel}</p>
        </div>
        <div className="flex max-w-full flex-col items-start gap-2 sm:items-end">
          <div className="flex max-w-full items-center gap-2">
            <div className="max-w-full overflow-x-auto">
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
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              title="Minimizar performance por vendedores"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white active:scale-95"
            >
              <ChevronDown className="h-3.5 w-3.5 rotate-180" />
            </button>
          </div>
          {datePreset === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2">
              <DatePickerButton
                label="De"
                value={customStart}
                max={customEnd}
                rangeStart={customStart}
                rangeEnd={customEnd}
                onChange={setCustomStart}
              />
              <span className="text-xs text-[#2a4a68]">→</span>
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
          ) : null}
          {error ? (
            <button
              type="button"
              onClick={() => setReloadKey((current) => current + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] px-2.5 py-1.5 text-[10px] font-medium text-text-secondary/50 transition hover:border-white/[0.13] hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              Tentar novamente
            </button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="grid gap-3 p-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-xl bg-white/[0.035]" />
          ))}
        </div>
      ) : error ? (
        <p className="px-5 py-8 text-center text-xs text-rose-200/60">{error}</p>
      ) : sellers.length === 0 ? (
        <p className="px-5 py-8 text-center text-xs text-text-secondary/40">
          Nenhum vendedor com resultado no período.
        </p>
      ) : (
        <div className="grid gap-3 p-4 md:grid-cols-3">
          {sellers.map((seller, index) => (
            <article
              key={seller.sellerId}
              className="rounded-xl border border-white/[0.065] bg-white/[0.025] p-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-extrabold tabular-nums ${rankStyle[index]}`}
                >
                  {index + 1}
                </span>
                <p className="truncate text-sm font-semibold text-white/85">{seller.sellerName}</p>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/[0.05] pt-3">
                <div>
                  <p className="text-[9px] uppercase tracking-[0.08em] text-text-secondary/35">Número de vendas</p>
                  <p className="mt-1 text-sm font-semibold text-white">{seller.sales.toLocaleString('pt-BR')}</p>
                </div>
                <div className="text-center">
                  <p className="text-[9px] uppercase tracking-[0.08em] text-text-secondary/35">Valor</p>
                  <p className="mt-1 text-sm font-semibold text-white">{formatCurrency(seller.revenue)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[9px] uppercase tracking-[0.08em] text-text-secondary/35">Ticket médio</p>
                  <p className="mt-1 text-sm font-semibold text-white">{formatCurrency(seller.avgTicket)}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default TopSellersCard;
