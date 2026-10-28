import clsx from 'clsx';

interface StatusBadgeProps {
  label: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
  subtle?: boolean;
}

const textTone: Record<NonNullable<StatusBadgeProps['tone']>, string> = {
  default: 'text-text-secondary',
  success: 'text-ok',
  warning: 'text-warn',
  danger: 'text-danger',
  info: 'text-primary'
};

const dotTone: Record<NonNullable<StatusBadgeProps['tone']>, string> = {
  default: 'bg-text-muted',
  success: 'bg-ok',
  warning: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-primary'
};

// Status sem caixa: texto colorido com um ponto.
const StatusBadge = ({ label, tone = 'default', subtle = false }: StatusBadgeProps) => {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] leading-5',
        textTone[tone],
        subtle && 'opacity-80'
      )}
    >
      <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', dotTone[tone])} aria-hidden="true" />
      {label}
    </span>
  );
};

export default StatusBadge;
