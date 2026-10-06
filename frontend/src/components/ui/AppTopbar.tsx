import { LogOut, Menu } from 'lucide-react';

interface AppTopbarProps {
  title?: string;
  onOpenMenu: () => void;
  onLogout: () => void;
  logoutLoading?: boolean;
}

const AppTopbar = ({ title, onOpenMenu, onLogout, logoutLoading = false }: AppTopbarProps) => {
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0d1522]/95 backdrop-blur-xl lg:hidden">
      <div className="flex h-14 items-center justify-between gap-2 px-3">
        <button
          type="button"
          onClick={onOpenMenu}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition hover:border-white/25 hover:text-white"
          aria-label="Abrir menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <p className="min-w-0 flex-1 truncate px-2 text-center text-sm font-semibold tracking-tight text-white">
          {title || 'Pharmacom HUB'}
        </p>
        <button
          type="button"
          onClick={onLogout}
          disabled={logoutLoading}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
          aria-label="Sair da conta"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};

export default AppTopbar;
