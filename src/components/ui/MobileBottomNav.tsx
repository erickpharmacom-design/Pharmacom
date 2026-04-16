import { ComponentType, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Box, Grid3X3, LogOut, MoreHorizontal, ShoppingCart, Warehouse, X } from 'lucide-react';
import { navItems } from '@/constants/nav';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';

type PrimaryItem = {
  label: string;
  path: string;
  icon: ComponentType<{ className?: string }>;
};

const primaryItems: PrimaryItem[] = [
  { label: 'Início', path: '/dashboard', icon: Grid3X3 },
  { label: 'Estoque', path: '/inventory', icon: Warehouse },
  { label: 'Produtos', path: '/products', icon: Box },
  { label: 'Vendas', path: '/orders/sales', icon: ShoppingCart }
];

const MobileBottomNav = () => {
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { tokens, clear } = useAuth();

  const secondaryItems = useMemo(
    () =>
      navItems.filter(
        (item) => !primaryItems.some((primary) => primary.path === item.path)
      ),
    []
  );

  const isMoreActive = secondaryItems.some((item) =>
    location.pathname.startsWith(item.path)
  );

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [moreOpen]);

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
    <>
      {moreOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMoreOpen(false)}
            aria-label="Fechar menu"
          />

          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-white/10 bg-[#0b111a] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 shadow-[0_-14px_34px_rgba(0,0,0,0.45)]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Mais opções</h3>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition hover:border-white/20 hover:text-white"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {secondaryItems.map((item) => {
                const active = location.pathname.startsWith(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={clsx(
                      'flex min-h-[4.1rem] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center text-[11px] font-medium transition',
                      active
                        ? 'border-primary/50 bg-primary/18 text-primary'
                        : 'border-white/8 bg-white/[0.03] text-text-secondary hover:border-white/20 hover:text-white'
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutLoading}
                className="flex min-h-[4.1rem] flex-col items-center justify-center gap-1 rounded-xl border border-white/8 bg-white/[0.03] px-2 py-2 text-center text-[11px] font-medium text-text-secondary transition hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-70"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>{logoutLoading ? 'Saindo...' : 'Sair'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[linear-gradient(180deg,rgba(9,16,27,0.96),rgba(7,13,22,0.98))] shadow-[0_-10px_30px_rgba(0,0,0,0.35)] backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid max-w-full grid-cols-5 gap-1 px-2 pb-[calc(0.55rem+env(safe-area-inset-bottom))] pt-2">
          {primaryItems.map((item) => {
            const active = location.pathname.startsWith(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={clsx(
                  'flex min-h-[3.8rem] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[10px] font-medium leading-tight transition',
                  active
                    ? 'bg-primary/18 text-primary'
                    : 'text-text-secondary hover:bg-white/7 hover:text-white'
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={clsx(
              'flex min-h-[3.8rem] flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[10px] font-medium leading-tight transition',
              isMoreActive || moreOpen
                ? 'bg-primary/18 text-primary'
                : 'text-text-secondary hover:bg-white/7 hover:text-white'
            )}
            aria-label="Abrir mais opções"
          >
            <MoreHorizontal className="h-4 w-4 shrink-0" />
            <span>Mais</span>
          </button>
        </div>
      </nav>
    </>
  );
};

export default MobileBottomNav;

