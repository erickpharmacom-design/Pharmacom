import { ReactNode, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import clsx from 'clsx';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  /** Classes extras do painel; um fundo (bg-*) vindo daqui substitui o bg-surface padrão. */
  panelClassName?: string;
}

// Painel lateral limpo: superfície única, cabeçalho com título e botão de fechar discreto.
const SideDrawer = ({ open, onClose, title, children, panelClassName }: SideDrawerProps) => {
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

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        className={clsx(
          'ml-auto flex h-full w-full max-w-xl flex-col text-text-primary shadow-elevated sm:rounded-l-xl',
          !/(^|\s)bg-/.test(panelClassName ?? '') && 'bg-surface',
          panelClassName
        )}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : 'Detalhes'}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-4 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            {title && (
              <h2 id={titleId} className="break-words text-[17px] font-semibold leading-tight text-text-primary">
                {title}
              </h2>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
            aria-label="Fechar"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 [scrollbar-color:rgb(var(--c-contrast)/0.14)_transparent] [scrollbar-width:thin] sm:px-6 sm:pb-6">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default SideDrawer;
