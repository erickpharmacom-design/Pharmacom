import { useMemo, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  DatePickerButton,
  formatDateRange,
  toIsoDate,
} from '@/components/ui/DateRangePicker';
import type { SellerReportRecord } from '@/services/sellers-report.service';
import { errorMessage, useSellersReport } from './dashboardQueries';
import { formatCurrency } from '@/utils/format';

// Desktop: colunas alinhadas sob cabeçalho discreto. Celular: nome primeiro, valor à direita.
const SELLER_GRID = 'md:grid md:grid-cols-[minmax(0,1fr)_9rem_9rem_9rem] md:items-center md:gap-6';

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

  const { data: report, isPending: loading, error: queryError, refetch } = useSellersReport(startDate, endDate);
  const sellers: SellerReportRecord[] = useMemo(() => report?.sellers.slice(0, 3) ?? [], [report]);
  const error = queryError && !report ? errorMessage(queryError, 'Falha ao carregar os vendedores.') : null;

  if (collapsed) {
    const leadingSeller = sellers[0];

    return (
      <section className="border-t border-line">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expandir performance por vendedores"
          aria-expanded={false}
          className="group flex min-h-[56px] w-full items-center gap-3 py-3 text-left"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[15px] font-semibold text-text-primary">Performance por vendedores</span>
            <span className="text-[13px] tabular-nums text-text-muted">{periodLabel}</span>
            {!loading && !error && leadingSeller ? (
              <span className="text-[13px] text-text-secondary">
                Líder: <span className="font-medium text-text-primary">{leadingSeller.sellerName}</span>
                {' · '}
                <span className="tabular-nums">{formatCurrency(leadingSeller.revenue)}</span>
              </span>
            ) : null}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
        </button>
      </section>
    );
  }

  return (
    <section className="border-t border-line pb-8">
      <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Minimizar performance por vendedores"
          aria-expanded
          className="group flex min-w-0 items-baseline gap-x-3 py-1 text-left"
        >
          <h2 className="truncate text-[15px] font-semibold text-text-primary">Performance por vendedores</h2>
          <span className="hidden text-[13px] tabular-nums text-text-muted sm:inline">{periodLabel}</span>
          <ChevronDown className="h-4 w-4 shrink-0 translate-y-0.5 rotate-180 self-center text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="-mx-4 flex min-w-0 items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Período dos vendedores">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={datePreset === preset.id}
                onClick={() => setDatePreset(preset.id)}
                className={`h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors ${
                  datePreset === preset.id
                    ? 'bg-white/[0.08] font-medium text-text-primary'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {preset.label}
              </button>
            ))}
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
          ) : null}
        </div>

        {loading ? (
          <div aria-busy="true" aria-label="Carregando vendedores">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="flex items-center gap-3 border-b border-line py-4 last:border-b-0">
                <span className="h-3.5 w-1/3 animate-pulse rounded bg-white/[0.06]" />
                <span className="ml-auto h-3.5 w-24 animate-pulse rounded bg-white/[0.05]" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-sm text-danger">{error}</p>
            <Button variant="ghost" size="sm" onClick={() => void refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </div>
        ) : sellers.length === 0 ? (
          <p className="py-6 text-sm text-text-secondary">Nenhum vendedor com resultado no período.</p>
        ) : (
          <div>
            <div
              className={`hidden border-b border-line pb-2.5 text-[12.5px] text-text-secondary ${SELLER_GRID}`}
              role="presentation"
            >
              <span>Vendedor</span>
              <span className="text-right">Número de vendas</span>
              <span className="text-right">Ticket médio</span>
              <span className="text-right">Valor</span>
            </div>
            <ol>
              {sellers.map((seller, index) => (
                <li
                  key={seller.sellerId}
                  className={`flex items-center gap-3 border-b border-line py-3.5 last:border-b-0 ${SELLER_GRID}`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      className={`w-5 shrink-0 text-center text-sm font-semibold tabular-nums ${index === 0 ? 'text-primary' : 'text-text-muted'}`}
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-medium text-text-primary">{seller.sellerName}</p>
                      <p className="mt-0.5 truncate text-[13px] tabular-nums text-text-secondary md:hidden">
                        {seller.sales.toLocaleString('pt-BR')} venda{seller.sales !== 1 ? 's' : ''} · ticket {formatCurrency(seller.avgTicket)}
                      </p>
                    </div>
                  </div>
                  <span className="hidden text-right text-sm tabular-nums text-text-secondary md:block">
                    {seller.sales.toLocaleString('pt-BR')}
                  </span>
                  <span className="hidden text-right text-sm tabular-nums text-text-secondary md:block">
                    {formatCurrency(seller.avgTicket)}
                  </span>
                  <span className="shrink-0 text-right text-[15px] font-semibold tabular-nums text-text-primary">
                    {formatCurrency(seller.revenue)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
};

export default TopSellersCard;
