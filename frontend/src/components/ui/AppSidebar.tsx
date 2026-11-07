import { Fragment, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import clsx from 'clsx';
import { useNavItems } from '@/hooks/useAccess';
import BrandLogo from './BrandLogo';
import ThemeToggle from './ThemeToggle';
import AlertsBell from './AlertsBell';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/lib/theme';
import { logout as apiLogout } from '@/services/auth.service';
import { getFirstName } from '@/utils/format';

// Rótulos só aparecem com o menu aberto (passar o mouse ou navegar pelo teclado).
const revealCls = 'whitespace-nowrap opacity-0 transition-opacity duration-150 group-hover/side:opacity-100 group-has-[:focus-visible]/side:opacity-100';
const itemCls = 'flex h-10 w-full items-center gap-3 rounded-lg px-[15px] text-sm transition-colors';

/**
 * Menu lateral do desktop: fechado é uma faixa de ícones (72px); ao passar o mouse (ou focar
 * pelo teclado) abre para 240px por cima do conteúdo, sem empurrar a página. O celular usa a
 * barra de abas + "Mais".
 */
const AppSidebar = () => {
  const [logoutLoading, setLogoutLoading] = useState(false);
  const location = useLocation();
  const navItems = useNavItems();
  const navigate = useNavigate();
  const { tokens, clear } = useAuth();
  const { theme } = useTheme();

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
    // Reserva só a largura da faixa fechada; o menu aberto flutua por cima.
    <div className="relative w-[72px] shrink-0">
      <aside
        className={clsx(
          'group/side fixed inset-y-0 left-0 z-40 flex w-[72px] flex-col overflow-hidden border-r border-line bg-background',
          'transition-[width,box-shadow] duration-200 ease-out',
          'hover:w-60 hover:shadow-elevated has-[:focus-visible]:w-60 has-[:focus-visible]:shadow-elevated'
        )}
        aria-label="Menu"
      >
        {/* Rola sem barra: a barra comia a largura da faixa de 72px e cortava o destaque do item ativo. */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Fechado: só os três blocos da marca; aberto: logo completo. */}
          <div className="relative h-9">
            <BrandLogo className="absolute left-[11px] top-1/2 h-[22px] w-auto -translate-y-1/2 opacity-0 transition-opacity duration-150 group-hover/side:opacity-100 group-has-[:focus-visible]/side:opacity-100" />
            <svg
              viewBox="196 43 90 41"
              className="absolute left-[14px] top-1/2 h-[14px] w-auto -translate-y-1/2 transition-opacity duration-150 group-hover/side:opacity-0 group-has-[:focus-visible]/side:opacity-0"
              aria-hidden="true"
            >
              <g fill="#1FA8FF">
                <path d="M202 43H226L220 84H196L202 43Z" />
                <path d="M232 43H256L250 84H226L232 43Z" />
                <path d="M262 43H286L280 84H256L262 43Z" />
              </g>
            </svg>
          </div>

          <nav className="mt-5" aria-label="Navegação principal">
            {navItems.map((item, index) => {
              const active = location.pathname.startsWith(item.path);
              const showGroupLabel = Boolean(item.group) && item.group !== navItems[index - 1]?.group;

              return (
                <Fragment key={item.path}>
                  {showGroupLabel ? (
                    // Fechado: um traço curto separa os grupos; aberto: o nome do grupo.
                    <div className={clsx('relative flex h-7 items-center px-[15px]', index > 0 && 'mt-3')}>
                      <span className="absolute left-[15px] h-px w-[18px] bg-line transition-opacity duration-150 group-hover/side:opacity-0 group-has-[:focus-visible]/side:opacity-0" />
                      <span className={clsx('text-xs font-medium text-text-muted', revealCls)}>{item.group}</span>
                    </div>
                  ) : null}
                  <Link
                    to={item.path}
                    aria-current={active ? 'page' : undefined}
                    title={item.label}
                    className={clsx(
                      itemCls,
                      active
                        ? 'bg-white/[0.06] font-medium text-text-primary'
                        : 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary'
                    )}
                  >
                    <item.icon className={clsx('h-[18px] w-[18px] shrink-0', active && 'text-primary')} strokeWidth={1.8} />
                    <span className={revealCls}>{item.label}</span>
                  </Link>
                </Fragment>
              );
            })}
          </nav>
        </div>

        <div className="shrink-0 space-y-1 px-3 pb-2">
          <AlertsBell className={clsx(itemCls, 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary')}>
            <span className={revealCls}>Pontos de atenção</span>
          </AlertsBell>
          <ThemeToggle className={clsx(itemCls, 'text-text-secondary hover:bg-white/[0.04] hover:text-text-primary')}>
            <span className={revealCls}>{theme === 'dark' ? 'Tema escuro' : 'Tema claro'}</span>
          </ThemeToggle>
        </div>

        <div className="flex shrink-0 items-center gap-3 border-t border-line px-5 py-4">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
            title={userLabel}
          >
            {userInitial}
          </div>
          <p className={clsx('min-w-0 flex-1 truncate text-[13px] text-text-secondary', revealCls)}>{getFirstName(userLabel)}</p>
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={logoutLoading}
            className={clsx(
              '-mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-white/[0.06] hover:text-text-primary disabled:opacity-40',
              revealCls
            )}
            aria-label="Sair da conta"
            title="Sair"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>
    </div>
  );
};

export default AppSidebar;
