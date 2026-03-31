import { Bell, Search, ChevronDown, LogOut } from 'lucide-react';
import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';

const AppTopbar = () => {
  const [focus, setFocus] = useState(false);
  const placeholder = useMemo(
    () => 'Buscar clientes, produtos ou pedidos',
    []
  );
  const navigate = useNavigate();
  const { tokens, clear } = useAuth();

  return (
    <header className="h-16 border-b border-white/5 bg-surface/60 backdrop-blur-xl flex items-center justify-between px-6">
      <div className={clsx(
        'flex items-center gap-3 w-1/2 transition-all',
        focus ? 'glow-ring bg-white/5 rounded-2xl px-3 py-2' : 'bg-white/5 rounded-2xl px-3 py-2'
      )}>
        <Search className="h-5 w-5 text-text-secondary" />
        <input
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          className="bg-transparent outline-none w-full text-sm placeholder:text-text-secondary/70"
          placeholder={placeholder}
          aria-label="Busca global"
        />
        <kbd className="text-[11px] text-text-secondary bg-white/5 px-2 py-1 rounded-lg border border-white/10">⌘ K</kbd>
      </div>
      <div className="flex items-center gap-3">
        <button className="relative h-10 w-10 rounded-xl border border-white/10 flex items-center justify-center hover:border-white/30 transition-colors">
          <Bell className="h-5 w-5" />
          <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-primary" />
        </button>
        <div className="flex items-center gap-3 px-3 py-2 rounded-xl border border-white/10 bg-white/5">
          <div className="h-9 w-9 rounded-full bg-primary/20 flex items-center justify-center text-sm font-semibold text-primary glow-ring">
            PL
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold">Camila Souza</p>
            <p className="text-xs text-text-secondary">Ops Lead</p>
          </div>
          <button
            onClick={async () => {
              try {
                if (tokens.access) {
                  await apiLogout(tokens.access);
                }
              } catch (err) {
                console.warn('Falha ao deslogar remotamente', err);
              } finally {
                clear();
                navigate('/login', { replace: true });
              }
            }}
            className="h-8 w-8 rounded-full border border-white/10 hover:border-primary/60 flex items-center justify-center transition-colors"
            aria-label="Sair"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
};

export default AppTopbar;
