import { PointerEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronRight, LogOut } from 'lucide-react';
import { useNavItems } from '@/hooks/useAccess';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import ThemeToggle from './ThemeToggle';
import { useTheme } from '@/lib/theme';

interface MobileMoreSheetProps {
  open: boolean;
  onClose: () => void;
  userLabel: string;
  onLogout: () => void;
  logoutLoading?: boolean;
}

// Arrastar para baixo mais que isto (px) fecha a folha.
const DISMISS_DISTANCE = 96;

// Lista agrupada do iOS (como em Ajustes): bloco arredondado na cor de superfície, linhas com divisor.
const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <section>
    {title ? <h3 className="px-4 pb-1.5 text-[13px] text-text-secondary">{title}</h3> : null}
    <div className="overflow-hidden rounded-xl bg-surface">{children}</div>
  </section>
);

/** "Mais" do celular: folha que sobe da base com os demais destinos, aparência e conta. */
const MobileMoreSheet = ({ open, onClose, userLabel, onLogout, logoutLoading = false }: MobileMoreSheetProps) => {
  const location = useLocation();
  const moreItems = useNavItems().filter((item) => !item.mobilePrimary);
  const [dragY, setDragY] = useState(0);
  const { theme } = useTheme();
  const dragStart = useRef<number | null>(null);
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    setDragY(0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragStart.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStart.current === null) return;
    setDragY(Math.max(0, event.clientY - dragStart.current));
  };
  const onPointerUp = () => {
    if (dragStart.current === null) return;
    dragStart.current = null;
    if (dragY > DISMISS_DISTANCE) onClose();
    else setDragY(0);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] flex items-end bg-black/40 lg:hidden"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        className={clsx(
          'sheet-enter flex max-h-[calc(100dvh-env(safe-area-inset-top)-2.5rem)] w-full flex-col rounded-t-2xl bg-background shadow-elevated',
          dragStart.current === null && 'transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]'
        )}
        style={{ transform: dragY ? `translateY(${dragY}px)` : undefined }}
        role="dialog"
        aria-modal="true"
        aria-label="Mais opções"
      >
        {/* Alça + título: arrastar para baixo fecha (como no iOS). */}
        <div
          className="shrink-0 cursor-grab touch-none select-none pb-2 pt-2"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="flex justify-center" aria-hidden="true">
            <span className="h-[5px] w-9 rounded-full bg-white/[0.18]" />
          </div>
          <div className="flex items-center justify-between px-5 pt-2">
            <h2 className="text-[20px] font-bold tracking-[-0.01em] text-text-primary">Mais</h2>
            <button
              type="button"
              onClick={onClose}
              onPointerDown={(event) => event.stopPropagation()}
              className="-mr-2 h-11 px-2 text-[17px] font-semibold text-primary"
            >
              OK
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2">
          <Group>
            <ul className="divide-y divide-line">
              {moreItems.map((item) => {
                const active = location.pathname.startsWith(item.path);
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={onClose}
                      aria-current={active ? 'page' : undefined}
                      className="flex min-h-[48px] items-center gap-3 px-4"
                    >
                      <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-primary/[0.12] text-primary">
                        <item.icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                      </span>
                      <span className={clsx('flex-1 text-[17px]', active ? 'font-semibold text-primary' : 'text-text-primary')}>
                        {item.label}
                      </span>
                      <ChevronRight className="h-4 w-4 text-text-muted" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Group>

          <Group title="Aparência">
            {/* Uma linha: sol no claro, lua no escuro; tocar alterna. */}
            <ThemeToggle className="flex min-h-[48px] w-full items-center gap-3 px-4 text-left text-text-primary">
              <span className="flex-1 text-[17px]">{theme === 'dark' ? 'Tema escuro' : 'Tema claro'}</span>
              <span className="text-[15px] text-primary">Mudar</span>
            </ThemeToggle>
          </Group>

          <Group title="Conta">
            <div className="flex min-h-[48px] items-center gap-3 border-b border-line px-4">
              <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-primary/15 text-[13px] font-semibold text-primary">
                {userLabel.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate text-[17px] text-text-primary">{userLabel}</span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              disabled={logoutLoading}
              className="flex min-h-[48px] w-full items-center gap-3 px-4 text-left text-[17px] text-danger disabled:opacity-50"
            >
              <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
              {logoutLoading ? 'Saindo…' : 'Sair da conta'}
            </button>
          </Group>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default MobileMoreSheet;
