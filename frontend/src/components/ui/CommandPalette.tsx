import { useEffect, useState } from 'react';
import { Command } from 'lucide-react';

const CommandPalette = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
      onClick={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-xl rounded-xl bg-surface p-4 shadow-elevated ring-1 ring-white/[0.06]">
        <div className="flex items-center gap-2.5 text-text-secondary">
          <Command className="h-4 w-4" aria-hidden="true" />
          <p className="text-[13px]">Paleta de comandos</p>
        </div>
        <p className="py-10 text-center text-sm text-text-secondary">Nenhuma ação disponível.</p>
      </div>
    </div>
  );
};

export default CommandPalette;
