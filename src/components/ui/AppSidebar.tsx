import { Fragment, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import clsx from 'clsx';
import { navItems } from '@/constants/nav';
import pharmacomLabsLogo from '@/assets/brand/pharmacom-labs-logo.svg';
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
        'flex flex-col justify-between border-r border-white/10 bg-[#0d1522]/95 backdrop-blur-xl transition-[width] duration-300 ease-out',
        mobile
          ? 'h-full w-[18.5rem] max-w-[85vw]'
          : 'group/sidebar sticky top-0 h-screen w-[4.75rem] shrink-0 overflow-hidden hover:w-56'
      )}
    >
      <div className={clsx('space-y-4 py-4', mobile ? 'px-3' : 'px-3')}>
        <div className={clsx('relative flex h-10 items-center', mobile ? 'gap-2' : 'justify-center group-hover/sidebar:justify-start')}>
          {!mobile ? (
            <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-[#111f2f] p-1 transition group-hover/sidebar:scale-0 group-hover/sidebar:opacity-0">
              <img
                src={pharmacomLabsLogo}
                alt="Pharmacom"
                className="h-full w-full object-contain"
              />
            </span>
          ) : null}
          <img
            src={pharmacomLabsLogo}
            alt="Pharmacom Labs"
            className={clsx(
              'h-10 w-[150px] max-w-none object-contain',
              mobile
                ? ''
                : 'absolute left-0 translate-x-2 opacity-0 transition duration-200 group-hover/sidebar:translate-x-0 group-hover/sidebar:opacity-100'
            )}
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

        <nav className="space-y-1" aria-label="Navegação principal">
          {navItems.map((item, index) => {
            const active = location.pathname.startsWith(item.path);
            const showGroupLabel = Boolean(item.group) && item.group !== navItems[index - 1]?.group;

            return (
              <Fragment key={item.path}>
                {showGroupLabel ? (
                  <div className="mt-3 border-t border-white/5 pt-3 first:mt-0 first:border-t-0 first:pt-0">
                    <span
                      className={clsx(
                        'block truncate px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/30',
                        mobile
                          ? ''
                          : 'max-w-0 overflow-hidden opacity-0 transition-all duration-200 group-hover/sidebar:max-w-40 group-hover/sidebar:opacity-100'
                      )}
                    >
                      {item.group}
                    </span>
                  </div>
                ) : null}
                <Link
                  to={item.path}
                  onClick={onNavigate}
                  className={clsx(
                    'group/item flex items-center rounded-lg px-2.5 py-2 text-sm transition-all',
                    mobile ? 'gap-3' : 'justify-center gap-0 group-hover/sidebar:justify-start group-hover/sidebar:gap-3',
                    active
                      ? 'bg-primary/12 text-primary'
                      : 'text-text-secondary hover:bg-white/6 hover:text-white'
                  )}
                >
                  <item.icon className="sidebar-nav-icon h-4.5 w-4.5 shrink-0" />
                  <span className={clsx(
                    'truncate text-[13px] font-medium',
                    mobile ? '' : 'max-w-0 overflow-hidden opacity-0 transition-all duration-200 group-hover/sidebar:max-w-40 group-hover/sidebar:opacity-100'
                  )}>
                    {item.label}
                  </span>
                </Link>
              </Fragment>
            );
          })}
        </nav>
      </div>

      <div className={clsx('border-t border-white/[0.05] py-3', mobile ? 'px-4' : 'px-3')}>
        <div className={clsx('flex items-center', mobile ? 'gap-2.5' : 'justify-center gap-0 group-hover/sidebar:justify-start group-hover/sidebar:gap-2.5')}>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary/70">
            {userInitial}
          </div>
          <p className={clsx(
            'min-w-0 flex-1 truncate text-[12px] text-text-secondary/60',
            mobile ? '' : 'max-w-0 overflow-hidden opacity-0 transition-all duration-200 group-hover/sidebar:max-w-40 group-hover/sidebar:opacity-100'
          )}>{userLabel}</p>
          <button
            type="button"
            onClick={() => { void handleLogout(); onNavigate?.(); }}
            disabled={logoutLoading}
            className={clsx(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary/35 transition-colors hover:bg-white/[0.06] hover:text-white disabled:opacity-40',
              !mobile && 'max-w-0 overflow-hidden opacity-0 transition-all duration-200 group-hover/sidebar:max-w-7 group-hover/sidebar:opacity-100'
            )}
            aria-label="Sair da conta"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};

export default AppSidebar;

