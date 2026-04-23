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
    <div className="command-palette-backdrop" role="dialog" aria-modal="true">
      <div className="command-palette-panel scroll-area">
        <div className="flex items-center gap-3 mb-2 text-text-secondary">
          <Command className="h-5 w-5" />
          <p className="text-sm">Command Palette (placeholder) — integre ações rápidas futuramente.</p>
        </div>
        <div className="h-32 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-text-secondary">
          Em breve: busca de comandos, navegação, atalhos e ações rápidas.
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
