import clsx from 'clsx';

interface StatCardProps {
  label: string;
  value: string | number;
  helper?: string;
  trend?: {
    value: string;
    direction: 'up' | 'down' | 'flat';
  };
  tone?: 'default' | 'alert' | 'positive';
  sparkline?: number[];
  mobileCompact?: boolean;
}

const buildSparklinePoints = (values: number[], width = 88, height = 28) => {
  const safeValues = values.length > 1 ? values : [0, values[0] ?? 0];
  const max = Math.max(...safeValues, 1);
  const min = Math.min(...safeValues, 0);
  const range = Math.max(max - min, 1);

  return safeValues
    .map((item, index) => {
      const x = (index / Math.max(safeValues.length - 1, 1)) * width;
      const y = height - ((item - min) / range) * height;
      return `${x},${y}`;
    })
    .join(' ');
};

const StatCard = ({
  label,
  value,
  helper,
  trend,
  tone = 'default',
  sparkline,
  mobileCompact = false
}: StatCardProps) => {
  const sparklinePoints = sparkline && sparkline.length > 0 ? buildSparklinePoints(sparkline) : '';

  return (
    <div
      className={clsx(
        'card-surface rounded-xl border border-white/10 transition hover:border-white/20',
        mobileCompact ? 'p-3.5 md:p-5' : 'p-4 md:p-5',
        tone === 'alert' && 'ring-1 ring-orange-400/30',
        tone === 'positive' && 'ring-1 ring-emerald-400/30'
      )}
    >
      <p className="text-[12px] font-medium text-text-secondary/70 sm:text-xs sm:uppercase sm:tracking-wide sm:text-text-secondary">
        {label}
      </p>
      <div className={clsx('mt-1.5 flex items-end justify-between gap-3', mobileCompact ? 'mt-1' : 'mt-2')}>
        <h3 className={clsx('leading-tight text-white', mobileCompact ? 'text-[22px] font-semibold sm:text-2xl' : 'text-[25px] font-semibold sm:text-2xl')}>
          {value}
        </h3>
        {sparklinePoints ? (
          <svg
            viewBox="0 0 88 28"
            className="h-7 w-[5.5rem] shrink-0 sm:hidden"
            aria-hidden="true"
          >
            <polyline
              points={sparklinePoints}
              fill="none"
              stroke="rgba(85,194,255,0.85)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : null}
      </div>
      {(trend || helper) ? (
        <div className={clsx('mt-1.5 flex flex-col gap-1', mobileCompact ? 'mt-1' : 'mt-1.5')}>
          {trend ? (
            <p
              className={clsx(
                'text-[12px] font-medium',
                trend.direction === 'up' && 'text-emerald-300',
                trend.direction === 'down' && 'text-rose-300',
                trend.direction === 'flat' && 'text-text-secondary'
              )}
            >
              {trend.value}
            </p>
          ) : null}
          {helper ? <p className="text-[12px] text-text-secondary/80">{helper}</p> : null}
        </div>
      ) : null}
    </div>
  );
};

export default StatCard;
