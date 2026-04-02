import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { navItems } from '@/constants/nav';
import { LogOut, MoreVertical } from 'lucide-react';
import clsx from 'clsx';
import pharmacomSportsLogo from '@/assets/brand/pharmacom-sports-logo.svg';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';

const AppSidebar = () => {
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { tokens, clear } = useAuth();
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!accountMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [accountMenuOpen]);

  return (
    <aside
      className="sticky top-0 flex h-screen w-56 flex-col justify-between border-r border-white/5 bg-surface/90 backdrop-blur-xl transition-all duration-300"
    >
      <div className="space-y-4 px-3 py-4">
        <div className="flex items-center justify-center">
          <img
            src={pharmacomSportsLogo}
            alt="Pharmacom Sports"
            className="h-10 w-[150px] object-contain"
          />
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
                className={clsx(
                  'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors',
                  active
                    ? 'bg-primary/12 text-primary'
                    : 'text-text-secondary hover:text-white hover:bg-white/6'
                )}
              >
                <item.icon className="h-4.5 w-4.5 shrink-0" />
                <span className="truncate text-[13px] font-medium">
                  {item.label}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/5 px-3 py-3">
        <div
          ref={accountMenuRef}
          className="relative rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-primary/15 text-xs font-semibold text-primary">
              {userInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{userLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => setAccountMenuOpen((current) => !current)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/8 hover:text-white"
              aria-label="Abrir menu da conta"
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>

          {accountMenuOpen ? (
            <div className="absolute bottom-12 right-3 z-10 min-w-[140px] rounded-xl border border-white/10 bg-[#111315] p-1.5 shadow-[0_14px_30px_rgba(0,0,0,0.35)]">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  void handleLogout();
                }}
                disabled={logoutLoading}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-200 transition-colors hover:bg-white/8 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                role="menuitem"
              >
                <LogOut className="h-4 w-4" />
                <span>Sair</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  );
};

export default AppSidebar;
