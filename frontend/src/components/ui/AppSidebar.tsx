import { Fragment, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import clsx from 'clsx';
import { navItems } from '@/constants/nav';
import BrandLogo from './BrandLogo';
import ThemeSwitcher from './ThemeSwitcher';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';

interface AppSidebarProps {
  mobile?: boolean;
  onNavigate?: () => void;
  onRequestClose?: () => void;
}

// Menu fixo e aberto (sem expandir no hover): marca, grupos e usuário.
const AppSidebar = ({ mobile = false, onNavigate, onRequestClose }: AppSidebarProps) => {
  const [logoutLoading, setLogoutLoading] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { tokens, clear } = useAuth();

  const userLabel =
    (tokens.userName && tokens.userName.trim()) ||
    (tokens.user ? `Usuário ${tokens.user}` : 'Usuário');
  const userInitial = userLabel.charAt(0).toUpperCase();

  const handleLogout = async () => {
    if (logoutLoading) return;
    setLogoutLoading(true);

    try {
      if (tokens.access) {
        await apiLogout(tokens.access);
      }
    } catch {
    } finally {
      clear();
      navigate('/login', { replace: true });
      setLogoutLoading(false);
    }
  };

  return (
    <aside
      className={clsx(
        'flex flex-col bg-background',
        mobile
          ? 'h-full w-[18rem] max-w-[85vw] border-r border-line'
          : 'sticky top-0 h-screen w-60 shrink-0 border-r border-line'
      )}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5">
        <div className="flex h-9 items-center justify-between px-2">
          <BrandLogo className="h-[26px] w-auto" />
          {mobile ? (
            <button
              type="button"
              onClick={onRequestClose}
              className="-mr-1 flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary"
              aria-label="Fechar menu"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          ) : null}
        </div>

        <nav className="mt-7" aria-label="Navegação principal">
          {navItems.map((item, index) => {
            const active = location.pathname.startsWith(item.path);
            const showGroupLabel = Boolean(item.group) && item.group !== navItems[index - 1]?.group;

            return (
              <Fragment key={item.path}>
                {showGroupLabel ? (
                  <p className={clsx('px-2 pb-1.5 text-xs font-medium text-text-muted', index > 0 && 'mt-6')}>
                    {item.group}
                  </p>
                ) : null}
                <Link
                  to={item.path}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={clsx(
                    'flex h-9 items-center gap-3 rounded-lg px-2 text-sm transition-colors',
                    active
                      ? 'bg-white/[0.06] font-medium text-text-primary'
                      : 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
                  )}
                >
                  <item.icon className={clsx('h-[18px] w-[18px] shrink-0', active && 'text-primary')} strokeWidth={1.8} />
                  <span className="truncate">{item.label}</span>
                </Link>
              </Fragment>
            );
          })}
        </nav>
      </div>

      <div className="shrink-0 px-3 pb-3">
        <ThemeSwitcher />
      </div>

      <div className="flex shrink-0 items-center gap-2.5 border-t border-line px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pb-4">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
          {userInitial}
        </div>
        <p className="min-w-0 flex-1 truncate text-[13px] text-text-secondary">{userLabel}</p>
        <button
          type="button"
          onClick={() => { void handleLogout(); onNavigate?.(); }}
          disabled={logoutLoading}
          className="-mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-white/[0.06] hover:text-text-primary disabled:opacity-40"
          aria-label="Sair da conta"
          title="Sair"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
};

export default AppSidebar;
