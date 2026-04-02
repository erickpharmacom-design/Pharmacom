import { useMemo, useState } from 'react';
import SectionCard from './SectionCard';
import ModalShell from './ModalShell';
import { formatCurrency } from '@/utils/format';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  series?: number[];
  labels?: string[];
}

const defaultSeries = [62, 48, 72, 68, 80, 76, 90, 84, 92, 96, 88, 93];

const getCurrentYearMonthLabels = () => {
  const formatter = new Intl.DateTimeFormat('pt-BR', { month: 'short' });
  const labels: string[] = [];
  const year = new Date().getFullYear();

  for (let month = 0; month < 12; month += 1) {
    const date = new Date(year, month, 1);
    const shortMonth = formatter.format(date).replace('.', '');
    labels.push(shortMonth.charAt(0).toUpperCase() + shortMonth.slice(1));
  }

  return labels;
};

const defaultLabels = getCurrentYearMonthLabels();

const getDaysInMonth = (monthIndex: number) => {
  if (monthIndex < 0 || monthIndex > 11) return 30;
  const year = new Date().getFullYear();
  return new Date(year, monthIndex + 1, 0).getDate();
};

const ChartCard = ({ title, subtitle, series = defaultSeries, labels }: ChartCardProps) => {
  const fallbackLabels = defaultLabels.slice(0, series.length);
  const chartLabels = labels && labels.length === series.length ? labels : fallbackLabels;
  const maxValue = Math.max(...series, 1);
  const totalValue = series.reduce((acc, value) => acc + value, 0);
  const averageValue = totalValue / Math.max(series.length, 1);
  const bestMonthIndex = series.reduce(
    (bestIdx, value, idx) => (value > series[bestIdx] ? idx : bestIdx),
    0
  );
  const axisValues = [maxValue, maxValue * 0.66, maxValue * 0.33, 0];

  const [selectedMonthIndex, setSelectedMonthIndex] = useState(bestMonthIndex);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);

  const compactFormatter = new Intl.NumberFormat('pt-BR', {
    notation: 'compact',
    maximumFractionDigits: 1
  });
  const currencyFormatter = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const selectedSummary = useMemo(() => {
    const value = series[selectedMonthIndex] ?? 0;
    const daysInMonth = getDaysInMonth(selectedMonthIndex);
    const previousValue = selectedMonthIndex > 0 ? (series[selectedMonthIndex - 1] ?? 0) : null;
    const changeFromPrevious =
      previousValue == null || previousValue === 0
        ? null
        : ((value - previousValue) / previousValue) * 100;
    const shareInYear = totalValue > 0 ? (value / totalValue) * 100 : 0;

    return {
      label: chartLabels[selectedMonthIndex] || '-',
      value,
      averagePerDay: value / daysInMonth,
      shareInYear,
      changeFromPrevious
    };
  }, [chartLabels, selectedMonthIndex, series, totalValue]);

  return (
    <SectionCard title={title} subtitle={subtitle}>
      <div className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <p className="text-text-secondary">Total no ano</p>
            <p className="mt-1 text-sm font-semibold text-text-primary">
              {formatCurrency(totalValue)}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <p className="text-text-secondary">Média mensal</p>
            <p className="mt-1 text-sm font-semibold text-text-primary">
              {formatCurrency(averageValue)}
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <p className="text-text-secondary">Melhor mês</p>
            <p className="mt-1 text-sm font-semibold text-text-primary">
              {chartLabels[bestMonthIndex]} ({formatCurrency(series[bestMonthIndex] || 0)})
            </p>
          </div>
        </div>

        <div className="relative h-64 rounded-xl border border-white/10 bg-black/10 px-3 pb-3 pt-6">
          <div className="flex h-full gap-3">
            <div className="flex h-full w-14 flex-col justify-between pb-8 text-left text-[10px] text-text-secondary">
              {axisValues.map((tickValue, idx) => (
                <span key={`${tickValue}-${idx}`} className="whitespace-nowrap">
                  {compactFormatter.format(Math.round(tickValue))}
                </span>
              ))}
            </div>

            <div className="relative flex-1">
              <div className="pointer-events-none absolute inset-0 bottom-8 grid grid-rows-4">
                {[0, 1, 2, 3].map((line) => (
                  <div key={line} className="border-b border-white/5" />
                ))}
              </div>

              <div
                className="relative grid h-full items-end gap-3"
                style={{ gridTemplateColumns: `repeat(${Math.max(series.length, 1)}, minmax(0, 1fr))` }}
              >
                {series.map((value, idx) => {
                  const normalized = (value / maxValue) * 100;
                  const height = Math.max(12, Math.round(normalized));
                  const selected = idx === selectedMonthIndex;

                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedMonthIndex(idx);
                        setIsSummaryOpen(true);
                      }}
                      className="group flex h-full flex-col items-center justify-end gap-2 focus:outline-none"
                      aria-label={`Abrir resumo de ${chartLabels[idx]} com valor ${value}`}
                    >
                      <div className="flex h-44 w-full items-end">
                        <div
                          className={`w-full rounded-md border transition-all duration-200 ${
                            selected
                              ? 'border-primary/70 bg-gradient-to-t from-primary/45 to-primary/80 shadow-[0_0_0_1px_rgba(63,169,245,0.3)]'
                              : 'border-primary/30 bg-gradient-to-t from-primary/20 to-primary/50 group-hover:from-primary/35 group-hover:to-primary/70'
                          }`}
                          style={{ height: `${height}%` }}
                          aria-label={`${chartLabels[idx]}: ${value}`}
                          role="img"
                        />
                      </div>
                      <p
                        className={`text-[11px] transition-colors ${
                          selected ? 'text-white font-semibold' : 'text-text-secondary'
                        }`}
                      >
                        {chartLabels[idx] || '-'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-text-secondary">
          Clique em um mes do grafico para abrir o resumo detalhado.
        </p>
      </div>

      <ModalShell
        open={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        title={`Resumo de ${selectedSummary.label}`}
        panelClassName="max-w-4xl"
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-primary/25 bg-gradient-to-br from-primary/25 to-primary/5 px-4 py-3">
              <p className="text-[11px] font-semibold tracking-[0.08em] uppercase text-primary/90">
                Total vendido
              </p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {currencyFormatter.format(selectedSummary.value)}
              </p>
            </div>

            <div className="rounded-xl border border-white/12 bg-white/[0.03] px-4 py-3">
              <p className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-secondary">
                Media por dia
              </p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {currencyFormatter.format(selectedSummary.averagePerDay)}
              </p>
            </div>

            <div className="rounded-xl border border-white/12 bg-white/[0.03] px-4 py-3">
              <p className="text-[11px] font-semibold tracking-[0.08em] uppercase text-text-secondary">
                Participacao no ano
              </p>
              <p className="mt-1 text-2xl font-semibold text-white">
                {selectedSummary.shareInYear.toFixed(1)}%
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0f1824]/80 px-4 py-3">
            <p className="text-xs text-text-secondary">Comparativo mensal</p>
            <p className="mt-1 text-sm font-medium text-text-primary">
              {selectedSummary.changeFromPrevious == null ? (
                'Sem base de comparacao com o mes anterior.'
              ) : (
                <span
                  className={
                    selectedSummary.changeFromPrevious >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }
                >
                  {selectedSummary.changeFromPrevious >= 0 ? '+' : ''}
                  {selectedSummary.changeFromPrevious.toFixed(1)}% em relacao ao mes anterior
                </span>
              )}
            </p>
          </div>
        </div>
      </ModalShell>
    </SectionCard>
  );
};

export default ChartCard;
