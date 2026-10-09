import { LogOut } from 'lucide-react';
import pharmacomLabsLogo from '@/assets/brand/pharmacom-labs-logo.svg';

interface AppTopbarProps {
  onLogout: () => void;
  logoutLoading?: boolean;
}

// Só no celular: marca à esquerda e sair à direita. A navegação fica na barra inferior.
const AppTopbar = ({ onLogout, logoutLoading = false }: AppTopbarProps) => {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-background/90 backdrop-blur-xl lg:hidden">
      <div className="flex h-14 items-center justify-between gap-2 px-4">
        <img src={pharmacomLabsLogo} alt="Pharmacom" className="h-7 w-auto" />
        <button
          type="button"
          onClick={onLogout}
          disabled={logoutLoading}
          className="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary disabled:cursor-wait disabled:opacity-60"
          aria-label="Sair da conta"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>
    </header>
  );
};

export default AppTopbar;
