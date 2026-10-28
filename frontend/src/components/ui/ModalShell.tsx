import { ReactNode, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import clsx from 'clsx';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';

interface ModalShellProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  panelClassName?: string;
  size?: 'default' | 'desktop-form';
}

// Largura vinda de quem chama (ex.: "w-[min(560px,94vw)]") substitui a largura padrão.
const hasCustomWidth = (className?: string) => /(^|\s)(\w+:)?(max-)?w-/.test(className ?? '');
// Fundo vindo de quem chama (ex.: "bg-background") substitui o bg-surface padrão.
const hasCustomBackground = (className?: string) => /(^|\s)bg-/.test(className ?? '');

/**
 * Painel flutuante limpo: superfície única, sem bordas internas.
 * Celular: folha que sobe da base. Desktop: centralizado.
 * As ações do rodapé ficam no conteúdo (alinhadas à direita).
 */
const ModalShell = ({
  open,
  title,
  onClose,
  children,
  panelClassName,
  size = 'default'
}: ModalShellProps) => {
  const titleId = useId();
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const widthClassName = hasCustomWidth(panelClassName)
    ? null
    : size === 'desktop-form'
      ? 'w-full sm:max-w-4xl'
      : 'w-full sm:max-w-lg';

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center overscroll-contain bg-black/60 backdrop-blur-[2px] sm:items-center sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        className={clsx(
          'sheet-enter flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] min-h-0 flex-col overflow-hidden rounded-t-2xl text-text-primary shadow-elevated ring-1 ring-white/[0.06] sm:max-h-[calc(100dvh-3rem)] sm:rounded-xl',
          widthClassName,
          !hasCustomBackground(panelClassName) && 'bg-surface',
          panelClassName
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {/* Alça da folha (como no iOS), só no celular. */}
        <div className="flex shrink-0 justify-center pt-2 sm:hidden" aria-hidden="true">
          <span className="h-[5px] w-9 rounded-full bg-white/[0.18]" />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-4 px-5 pb-2 pt-2 sm:px-6 sm:pt-5">
          <h2 id={titleId} className="min-w-0 break-words text-[17px] font-semibold text-text-primary">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
            aria-label="Fechar janela"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:rgb(var(--c-contrast)/0.14)_transparent] [scrollbar-width:thin] px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-6">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ModalShell;
