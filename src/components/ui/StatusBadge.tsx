import clsx from 'clsx';

interface StatusBadgeProps {
  label: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
  subtle?: boolean;
}

const toneMap: Record<NonNullable<StatusBadgeProps['tone']>, string> = {
  default: 'bg-white/5 text-text-secondary badge-ring',
  success: 'bg-emerald-500/15 text-emerald-200',
  warning: 'bg-amber-400/15 text-amber-200',
  danger: 'bg-rose-500/15 text-rose-200',
  info: 'bg-primary/15 text-primary'
};

const StatusBadge = ({ label, tone = 'default', subtle = false }: StatusBadgeProps) => {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium uppercase tracking-wide',
        toneMap[tone],
        subtle && 'opacity-80'
      )}
    >
      <span
        className={clsx(
          'status-dot',
          tone === 'success' && 'bg-emerald-400',
          tone === 'warning' && 'bg-amber-300',
          tone === 'danger' && 'bg-rose-400',
          tone === 'info' && 'bg-primary',
          tone === 'default' && 'bg-accent-metal'
        )}
      />
      {label}
    </span>
  );
};

export default StatusBadge;
