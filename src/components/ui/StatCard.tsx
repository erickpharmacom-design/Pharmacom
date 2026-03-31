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
}

const StatCard = ({ label, value, helper, trend, tone = 'default' }: StatCardProps) => {
  return (
    <div
      className={clsx(
        'card-surface p-4 md:p-5 rounded-2xl border border-white/5 transition hover:border-white/15',
        tone === 'alert' && 'ring-1 ring-orange-400/30',
        tone === 'positive' && 'ring-1 ring-emerald-400/30'
      )}
    >
      <p className="text-text-secondary text-xs uppercase tracking-wide">{label}</p>
      <div className="flex items-end justify-between mt-2">
        <h3 className="text-2xl font-semibold leading-tight">{value}</h3>
        {trend && (
          <span
            className={clsx(
              'text-xs px-2 py-1 rounded-full badge-ring',
              trend.direction === 'up' && 'text-emerald-300',
              trend.direction === 'down' && 'text-rose-300',
              trend.direction === 'flat' && 'text-text-secondary'
            )}
          >
            {trend.value}
          </span>
        )}
      </div>
      {helper && <p className="text-sm text-text-secondary mt-1">{helper}</p>}
    </div>
  );
};

export default StatCard;
