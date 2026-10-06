import { RefreshCw } from 'lucide-react';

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
    title={loading ? 'Atualizando dados...' : label}
    className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] font-medium text-[#cbd9ea] transition hover:border-primary/55 hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-wait disabled:opacity-60 ${
      compact ? 'h-9 min-w-9 px-2.5 text-xs' : 'h-[42px] min-w-[42px] px-3 text-sm'
    }`}
  >
    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
    <span className="hidden lg:inline">{loading ? 'Atualizando...' : 'Atualizar'}</span>
  </button>
);

export default RefreshButton;
