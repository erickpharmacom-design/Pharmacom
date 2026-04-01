import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { navItems } from '@/constants/nav';
import { ChevronLeft, LogOut } from 'lucide-react';
import clsx from 'clsx';
import pharmacomSportsLogo from '@/assets/brand/pharmacom-sports-logo.svg';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';

const AppSidebar = () => {
  const [collapsed, setCollapsed] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { tokens, clear } = useAuth();

  const userLabel =
    (tokens.userName && tokens.userName.trim()) ||
    (tokens.user ? `Usuario ${tokens.user}` : 'Usuario');
  const userEmail = (tokens.userEmail && tokens.userEmail.trim()) || 'usuario@pharmacom.com.br';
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
        'h-screen sticky top-0 flex flex-col justify-between border-r border-white/5 bg-surface/90 backdrop-blur-xl shadow-elevated transition-all duration-300',
        collapsed ? 'w-20' : 'w-64'
      )}
    >
      <div className="px-3 py-5 space-y-5">
        <div className={clsx('flex items-center justify-center')}>
          {collapsed ? (
            <img
              src={pharmacomSportsLogo}
              alt="Pharmacom Sports"
              className="h-10 w-10 object-contain"
            />
          ) : (
            <img
              src={pharmacomSportsLogo}
              alt="Pharmacom Sports"
              className="h-12 w-[180px] object-contain"
            />
          )}
        </div>

        {!collapsed && (
          <p className="px-3 text-[11px] font-semibold tracking-[0.12em] text-text-secondary/85 uppercase">
            Menu
          </p>
        )}

        <nav className="space-y-1.5">
          {navItems.map((item) => {
            const active = location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={clsx(
                  'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
                  active
                    ? 'bg-primary/18 text-primary shadow-[0_10px_24px_rgba(63,169,245,0.15)]'
                    : 'text-text-secondary hover:text-white hover:bg-white/6'
                )}
              >
                <item.icon className="h-5 w-5 shrink-0" />
                {!collapsed && (
                  <span className="truncate text-sm font-medium">
                    {item.label}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className={clsx('px-4 py-4 border-t border-white/5', collapsed && 'space-y-3')}>
        {!collapsed ? (
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#3b3d40] px-3 py-2.5 shadow-[0_8px_20px_rgba(0,0,0,0.25)]">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 shrink-0 rounded-full border border-white/70 bg-[#c13f8e] text-black font-semibold flex items-center justify-center">
                  {userInitial}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{userLabel}</p>
                  <p className="truncate text-xs text-slate-300">{userEmail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleLogout();
                  }}
                  disabled={logoutLoading}
                  className="h-9 w-9 rounded-lg text-slate-200 transition-colors hover:bg-white/10 hover:text-white flex items-center justify-center"
                  aria-label="Sair da conta"
                  title="Sair"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>

            <button
              onClick={() => setCollapsed((v) => !v)}
              className="mb-1 h-8 w-8 shrink-0 rounded-full border border-white/10 hover:border-white/30 flex items-center justify-center"
              aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
            >
              <ChevronLeft className={clsx('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                void handleLogout();
              }}
              disabled={logoutLoading}
              className="h-10 w-10 rounded-xl border border-primary/35 text-primary hover:bg-primary/10 transition-colors flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed mx-auto"
              aria-label="Sair da conta"
              title="Sair"
            >
              <LogOut className="h-4 w-4" />
            </button>
            <div className="flex justify-center">
              <button
                onClick={() => setCollapsed((v) => !v)}
                className="h-8 w-8 rounded-full border border-white/10 hover:border-white/30 flex items-center justify-center"
                aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
              >
                <ChevronLeft className={clsx('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};

export default AppSidebar;
