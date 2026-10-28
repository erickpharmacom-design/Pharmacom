import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ImagePreviewProps {
  src: string | null;
  title?: string;
  onClose: () => void;
}

/** Foto ampliada por cima de tudo (inclusive menus abertos). Fecha no clique fora, no X ou no Esc. */
const ImagePreview = ({ src, title, onClose }: ImagePreviewProps) => {
  useEffect(() => {
    if (!src) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    // Captura: fecha a foto antes de o Esc chegar ao menu/modal por baixo.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [src, onClose]);

  if (!src || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-image-preview
      className="pointer-events-auto fixed inset-0 z-[10100] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title ? `Foto de ${title}` : 'Foto do produto'}
    >
      <figure className="flex max-h-full max-w-3xl flex-col items-center gap-3" onClick={(event) => event.stopPropagation()}>
        <img src={src} alt={title ?? ''} className="max-h-[75vh] w-auto rounded-xl bg-white/[0.04] object-contain shadow-elevated" />
        {title ? <figcaption className="text-center text-sm text-[#fff]/90">{title}</figcaption> : null}
      </figure>
      <button
        type="button"
        onClick={onClose}
        className="absolute right-5 top-5 flex h-10 w-10 items-center justify-center rounded-full bg-[#fff]/10 text-[#fff] transition-colors hover:bg-[#fff]/20"
        aria-label="Fechar foto"
      >
        <X className="h-5 w-5" />
      </button>
    </div>,
    document.body
  );
};

export default ImagePreview;
