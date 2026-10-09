import { RefreshCw } from 'lucide-react';
import clsx from 'clsx';

interface RefreshButtonProps {
  loading?: boolean;
  onClick: () => void;
  label?: string;
  compact?: boolean;
}

const RefreshButton = ({
  loading = false,
  onClick,
  label = 'Atualizar dados',
  compact = false
}: RefreshButtonProps) => (
  <button
    type="button"
    onClick={onClick}
    disabled={loading}
    aria-label={loading ? 'Atualizando dados' : label}
    title={loading ? 'Atualizando...' : label}
    className={clsx(
      'inline-flex shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary disabled:cursor-wait',
      compact ? 'h-8 w-8' : 'h-10 w-10'
    )}
  >
    <RefreshCw className={clsx('h-4 w-4', loading && 'animate-spin text-primary')} aria-hidden="true" />
  </button>
);

export default RefreshButton;
