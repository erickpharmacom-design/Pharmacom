import { ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalShellProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  panelClassName?: string;
  size?: 'default' | 'desktop-form';
}

const ModalShell = ({
  open,
  title,
  onClose,
  children,
  panelClassName,
  size = 'default'
}: ModalShellProps) => {
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const sizeClassName = size === 'desktop-form' ? 'overlay-panel-desktop-form' : 'max-w-xl';

  return createPortal(
    <div
      className="overlay-backdrop z-[9999]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
      >
        <div
        className={`overlay-panel ${sizeClassName} border border-[#223347] bg-[rgba(17,27,42,0.96)] ${panelClassName || ''}`}
        role="dialog"
        aria-modal="true"
      >
        <div className="overlay-panel-scroll">
          <div className="mb-5 flex items-center justify-between gap-4">
            <h3 className="text-xl font-semibold text-[#e7eef8]">{title}</h3>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#2d4259] text-[#b8c3d2] transition-colors hover:border-[#57779a] hover:text-white"
              aria-label="Fechar janela"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ModalShell;
