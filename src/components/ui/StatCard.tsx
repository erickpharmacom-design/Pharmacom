import clsx from 'clsx';

interface StatCardProps {
  label: string;
  value: string | number;
  helper?: string;
  trend?: { value: string; direction: 'up' | 'down' | 'flat' };
  tone?: 'default' | 'alert' | 'positive';
  sparkline?: number[];
  mobileCompact?: boolean;
}

const StatCard = ({ label, value, helper, mobileCompact = false }: StatCardProps) => {
  return (
    <div
      className={clsx(
        'rounded-xl border border-white/[0.07] bg-white/[0.025] transition hover:border-white/[0.11] hover:bg-white/[0.03]',
        mobileCompact ? 'p-3.5 md:p-4' : 'p-4 md:p-5'
      )}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary/45">
        {label}
      </p>
      <h3
        className={clsx(
          'mt-2 leading-none tabular-nums text-white',
          mobileCompact ? 'text-[20px] font-semibold sm:text-[22px]' : 'text-[22px] font-semibold sm:text-[24px]'
        )}
      >
        {value}
      </h3>
      {helper && (
        <p className="mt-1.5 text-[11px] leading-snug text-text-secondary/55">{helper}</p>
      )}
    </div>
  );
};

export default StatCard;
