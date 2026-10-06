import Tooltip from '@/components/ui/Tooltip';
import { formatCurrency } from '@/utils/format';

export interface AthleteChartSlice {
  id: string;
  label: string;
  profileTypeLabel?: string;
  value: number;
  pct: number;
  color: string;
}

interface AthletePerformanceChartProps {
  slices: AthleteChartSlice[];
  totalValue: number;
  size?: 'default' | 'compact';
}

const RADIUS = 40;
const STROKE_WIDTH = 14;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP_PCT = 0.8;

const formatPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

const AthletePerformanceChart = ({ slices, totalValue, size = 'default' }: AthletePerformanceChartProps) => {
  let cursor = 0;
  const isCompact = size === 'compact';

  return (
    <div className={isCompact ? 'flex items-center justify-center' : 'flex flex-col items-center gap-3'}>
      <div
        className={
          isCompact
            ? 'relative h-[64px] w-[64px] shrink-0'
            : 'relative h-[168px] w-[168px] shrink-0 sm:h-[188px] sm:w-[188px]'
        }
      >
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            className="text-white/[0.05]"
            strokeWidth={STROKE_WIDTH}
          />
          {slices.map((slice) => {
            const gap = slices.length > 1 ? GAP_PCT : 0;
            const visiblePct = Math.max(slice.pct - gap, slices.length > 1 ? 0.6 : slice.pct);
            const length = (visiblePct / 100) * CIRCUMFERENCE;
            const offset = (cursor / 100) * CIRCUMFERENCE;
            cursor += slice.pct;

            return (
              <Tooltip
                key={slice.id}
                content={
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-white">{slice.label}</span>
                    {slice.profileTypeLabel && (
                      <span className="text-text-secondary/60">{slice.profileTypeLabel}</span>
                    )}
                    <span className="tabular-nums">{formatCurrency(slice.value)}</span>
                    <span className="tabular-nums text-text-secondary/70">{formatPct(slice.pct)} do total</span>
                  </div>
                }
              >
                <circle
                  cx="50"
                  cy="50"
                  r={RADIUS}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={STROKE_WIDTH}
                  strokeLinecap="round"
                  strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
                  strokeDashoffset={-offset}
                  className="cursor-pointer transition-opacity hover:opacity-80"
                />
              </Tooltip>
            );
          })}
        </svg>
        {!isCompact && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
              Total atribuído
            </span>
            <span className="mt-1 text-[15px] font-bold tabular-nums text-white sm:text-[17px]">
              {formatCurrency(totalValue)}
            </span>
          </div>
        )}
      </div>

      {!isCompact && (
        <ul className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[11px]">
          {slices.map((slice) => (
            <li key={slice.id} className="flex min-w-0 items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
              <span className="max-w-[110px] truncate text-text-secondary/60">{slice.label}</span>
              <span className="shrink-0 tabular-nums text-text-secondary/40">{formatPct(slice.pct)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AthletePerformanceChart;
