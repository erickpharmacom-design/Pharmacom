import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import clsx from 'clsx';
import { navItems } from '@/constants/nav';
import pharmacomSportsLogo from '@/assets/brand/pharmacom-sports-logo.svg';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';

interface AppSidebarProps {
  mobile?: boolean;
  onNavigate?: () => void;
  onRequestClose?: () => void;
}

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
        'flex flex-col justify-between border-r border-white/10 bg-[#0d1522]/95 backdrop-blur-xl transition-all duration-300',
        mobile ? 'h-full w-[18.5rem] max-w-[85vw]' : 'sticky top-0 h-screen w-56'
      )}
    >
      <div className="space-y-4 px-3 py-4">
        <div className="flex items-center gap-2">
          <img
            src={pharmacomSportsLogo}
            alt="Pharmacom Sports"
            className="h-10 w-[150px] object-contain"
          />
          {mobile ? (
            <button
              type="button"
              onClick={onRequestClose}
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition-colors hover:border-white/20 hover:text-white"
              aria-label="Fechar menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-text-secondary/75">
          Menu
        </p>

        <nav className="space-y-1">
          {navItems.map((item) => {
            const active = location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                onClick={onNavigate}
                className={clsx(
                  'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors',
                  active
                    ? 'bg-primary/12 text-primary'
                    : 'text-text-secondary hover:bg-white/6 hover:text-white'
                )}
              >
                <item.icon className="h-4.5 w-4.5 shrink-0" />
                <span className="truncate text-[13px] font-medium">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/5 px-3 py-3">
        <div className="relative rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-primary/15 text-xs font-semibold text-primary">
              {userInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{userLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                void handleLogout();
                onNavigate?.();
              }}
              disabled={logoutLoading}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/8 hover:text-white disabled:cursor-not-allowed disabled:opacity-70"
              aria-label="Sair da conta"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default AppSidebar;

