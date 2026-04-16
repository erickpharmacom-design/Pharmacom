import { Menu } from 'lucide-react';

interface AppTopbarProps {
  title?: string;
  onOpenMenu: () => void;
}

const AppTopbar = ({ title, onOpenMenu }: AppTopbarProps) => {
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0c1625]/92 backdrop-blur-xl lg:hidden">
      <div className="flex h-14 items-center justify-between px-4">
        <button
          type="button"
          onClick={onOpenMenu}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition hover:border-white/25 hover:text-white"
          aria-label="Abrir menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <p className="truncate px-3 text-sm font-semibold tracking-tight text-white">{title || 'Pharmacom HUB'}</p>
        <div className="h-9 w-9" aria-hidden="true" />
      </div>
    </header>
  );
};

export default AppTopbar;
