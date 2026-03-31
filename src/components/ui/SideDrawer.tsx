import { ReactNode } from 'react';
import { X } from 'lucide-react';

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

const SideDrawer = ({ open, onClose, title, children }: SideDrawerProps) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-xl h-full card-surface border-l border-white/10 p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div>
            {title && <h3 className="text-xl font-semibold">{title}</h3>}
            <p className="text-sm text-text-secondary">Detalhes</p>
          </div>
          <button
            onClick={onClose}
            className="h-10 w-10 rounded-full border border-white/10 hover:border-white/40 flex items-center justify-center"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export default SideDrawer;
