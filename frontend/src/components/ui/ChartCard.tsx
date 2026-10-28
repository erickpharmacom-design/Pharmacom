import { useMemo, useState } from 'react';
import SectionCard from './SectionCard';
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

const chartWidth = 720;
const chartHeight = 240;
const chartPadding = {
  top: 20,
  right: 12,
  bottom: 34,
  left: 12
};

const buildSmoothPath = (points: Array<{ x: number; y: number }>) => {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x} ${points[0].y}`;

  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    const previous = points[index - 1] ?? current;
    const following = points[index + 2] ?? next;

    const controlPoint1X = current.x + (next.x - previous.x) / 6;
    const controlPoint1Y = current.y + (next.y - previous.y) / 6;
    const controlPoint2X = next.x - (following.x - current.x) / 6;
    const controlPoint2Y = next.y - (following.y - current.y) / 6;

    path += ` C ${controlPoint1X} ${controlPoint1Y}, ${controlPoint2X} ${controlPoint2Y}, ${next.x} ${next.y}`;
  }

  return path;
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
  const currentMonthIndex = Math.max(series.length - 1, 0);
  const axisValues = [maxValue, maxValue * 0.66, maxValue * 0.33, 0];

  const [activeMonthIndex, setActiveMonthIndex] = useState<number | null>(null);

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

  const displayedMonthIndex = activeMonthIndex ?? currentMonthIndex;

  const selectedSummary = useMemo(() => {
    const value = series[displayedMonthIndex] ?? 0;
    const daysInMonth = getDaysInMonth(displayedMonthIndex);
    return {
      label: chartLabels[displayedMonthIndex] || '-',
      value,
      averagePerDay: value / daysInMonth
    };
  }, [chartLabels, displayedMonthIndex, series, totalValue]);

  const chartPoints = useMemo(() => {
    const innerWidth = chartWidth - chartPadding.left - chartPadding.right;
    const innerHeight = chartHeight - chartPadding.top - chartPadding.bottom;

    return series.map((value, idx) => {
      const x =
        chartPadding.left + (innerWidth * idx) / Math.max(series.length - 1, 1);
      const y =
        chartPadding.top + innerHeight - (value / Math.max(maxValue, 1)) * innerHeight;

      return {
        idx,
        value,
        label: chartLabels[idx] || '-',
        x,
        y
      };
    });
  }, [chartLabels, maxValue, series]);

  const areaPath = useMemo(() => {
    if (chartPoints.length === 0) return '';

    const baseY = chartHeight - chartPadding.bottom;
    const line = buildSmoothPath(chartPoints);
    const start = `M ${chartPoints[0].x} ${baseY}`;
    const close = `L ${chartPoints[chartPoints.length - 1].x} ${baseY} Z`;

    return `${start} L ${chartPoints[0].x} ${chartPoints[0].y} ${line.slice(1)} ${close}`;
  }, [chartPoints]);

  const linePath = useMemo(() => {
    if (chartPoints.length === 0) return '';
    return buildSmoothPath(chartPoints);
  }, [chartPoints]);

  const highlightedPoint = chartPoints[displayedMonthIndex] ?? null;
  const isHighlightVisible = activeMonthIndex != null;

  const selectedTooltipClassName =
    displayedMonthIndex >= chartPoints.length - 2
      ? '-translate-x-full'
      : displayedMonthIndex === 0
        ? 'translate-x-0'
        : '-translate-x-1/2';


  return (
    <SectionCard title={title} subtitle={subtitle}>
      <div className="space-y-5">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:gap-0">
          <div className="min-w-0 sm:pr-5">
            <dt className="text-[13px] text-text-secondary">Total no ano</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
              {formatCurrency(totalValue)}
            </dd>
          </div>

          <div className="min-w-0 sm:border-l sm:border-line sm:px-5">
            <dt className="text-[13px] text-text-secondary">Média mensal</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
              {formatCurrency(averageValue)}
            </dd>
          </div>

          <div className="min-w-0 sm:border-l sm:border-line sm:pl-5">
            <dt className="text-[13px] text-text-secondary">Melhor mês</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
              {chartLabels[bestMonthIndex]}{' '}
              <span className="text-sm font-normal text-text-secondary">
                {formatCurrency(series[bestMonthIndex] || 0)}
              </span>
            </dd>
          </div>
        </dl>

        <div className="relative pt-2">
          <div className="relative flex h-52 gap-3 sm:h-64 sm:gap-4">
            <div className="flex h-full w-12 flex-col justify-between pb-8 text-left text-[11px] tabular-nums text-text-muted">
              {axisValues.map((tickValue, idx) => (
                <span key={`${tickValue}-${idx}`} className="whitespace-nowrap">
                  {compactFormatter.format(Math.round(tickValue)).replace('M', ' mi')}
                </span>
              ))}
            </div>

            <div className="relative flex-1">
              <div className="pointer-events-none absolute inset-0 bottom-8 grid grid-rows-4">
                {[0, 1, 2, 3].map((line) => (
                  <div key={line} className="border-b border-line" />
                ))}
              </div>

              {highlightedPoint ? (
                <div
                  className={`pointer-events-none absolute z-10 hidden rounded-lg bg-surface-raised px-3 py-2 text-left shadow-elevated ring-1 ring-white/[0.06] transition-[left,top,opacity,transform] duration-300 ease-out md:block ${selectedTooltipClassName} ${
                    isHighlightVisible ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{
                    left: `${(highlightedPoint.x / chartWidth) * 100}%`,
                    top: `${Math.max(highlightedPoint.y - 52, 6)}px`
                  }}
                >
                  <p className="text-[12px] text-text-secondary">{highlightedPoint.label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-primary">
                    {currencyFormatter.format(highlightedPoint.value)}
                  </p>
                </div>
              ) : null}

              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="h-full w-full overflow-visible"
                preserveAspectRatio="none"
                aria-label={`${title} em linha`}
                role="img"
              >
                <path d={areaPath} className="fill-primary/[0.07]" />

                <path
                  d={linePath}
                  fill="none"
                  className="stroke-primary"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {highlightedPoint ? (
                <div className="pointer-events-none absolute inset-0">
                  <div
                    className={`absolute w-px bg-primary/25 transition-[left,opacity] duration-300 ease-out ${
                      isHighlightVisible ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{
                      left: `${(highlightedPoint.x / chartWidth) * 100}%`,
                      top: `${(chartPadding.top / chartHeight) * 100}%`,
                      height: `${((chartHeight - chartPadding.bottom - chartPadding.top) / chartHeight) * 100}%`
                    }}
                  />
                  <div
                    className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-4 ring-background transition-[left,top,opacity] duration-300 ease-out ${
                      isHighlightVisible ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{
                      left: `${(highlightedPoint.x / chartWidth) * 100}%`,
                      top: `${(highlightedPoint.y / chartHeight) * 100}%`
                    }}
                  />
                </div>
              ) : null}

              <div
                className="absolute inset-0 grid"
                style={{ gridTemplateColumns: `repeat(${Math.max(series.length, 1)}, minmax(0, 1fr))` }}
              >
                {series.map((value, idx) => {
                  const point = chartPoints[idx];

                  return (
                    <button
                      key={idx}
                      type="button"
                      onMouseEnter={() => setActiveMonthIndex(idx)}
                      onMouseLeave={() => setActiveMonthIndex(null)}
                      onFocus={() => setActiveMonthIndex(idx)}
                      onBlur={() => setActiveMonthIndex(null)}
                      className="group relative h-full focus:outline-none"
                      aria-label={`Ver resumo de ${chartLabels[idx]} com valor ${value}`}
                    >
                      {point ? (
                        <span
                          className={`absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors ${
                            idx === displayedMonthIndex ? 'bg-primary/10' : 'bg-transparent group-hover:bg-primary/5'
                          }`}
                          style={{
                            left: `${(point.x / chartWidth) * 100}%`,
                            top: `${(point.y / chartHeight) * 100}%`
                          }}
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6">
                {chartPoints.map((point, idx) => (
                  <span
                    key={point.label}
                    className={`absolute bottom-0 -translate-x-1/2 text-[11px] transition-colors ${
                      idx === displayedMonthIndex ? 'font-medium text-text-primary' : 'text-text-muted'
                    }`}
                    style={{
                      left: `${(point.x / chartWidth) * 100}%`
                    }}
                  >
                    {point.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <p className="text-[12.5px] text-text-muted sm:hidden">
          Toque nos pontos da linha para ver os valores do período.
        </p>
        <p className="hidden text-[12.5px] text-text-muted sm:block">
          Passe o mouse sobre a linha para destacar os valores do período.
        </p>

        <dl className="grid grid-cols-2 gap-4 border-t border-line pt-4 sm:gap-0">
          <div className="min-w-0 sm:pr-5">
            <dt className="text-[13px] text-text-secondary">
              Total vendido
            </dt>
            <dd className="mt-1 truncate text-xl font-semibold tabular-nums text-text-primary sm:text-2xl">
              {currencyFormatter.format(selectedSummary.value)}
            </dd>
          </div>

          <div className="min-w-0 sm:border-l sm:border-line sm:pl-5">
            <dt className="text-[13px] text-text-secondary">Média por dia</dt>
            <dd className="mt-1 truncate text-xl font-semibold tabular-nums text-text-primary sm:text-2xl">
              {currencyFormatter.format(selectedSummary.averagePerDay)}
            </dd>
          </div>
        </dl>
      </div>
    </SectionCard>
  );
};

export default ChartCard;
