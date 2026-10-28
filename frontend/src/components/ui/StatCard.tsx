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

// Indicador sem caixa: rótulo pequeno, número em destaque e dica opcional.
// Em grade, a partir do desktop, uma linha fina separa um indicador do outro.
const StatCard = ({ label, value, helper, mobileCompact = false }: StatCardProps) => {
  return (
    <div className="min-w-0 py-1 md:[&:not(:first-child)]:border-l md:[&:not(:first-child)]:border-line md:[&:not(:first-child)]:pl-5">
      <p className="truncate text-[13px] text-text-secondary">{label}</p>
      <p
        className={clsx(
          'mt-1 truncate font-semibold leading-tight tabular-nums text-text-primary',
          mobileCompact ? 'text-xl sm:text-2xl' : 'text-2xl'
        )}
      >
        {value}
      </p>
      {helper && <p className="mt-1 text-[12.5px] leading-snug text-text-muted">{helper}</p>}
    </div>
  );
};

export default StatCard;
