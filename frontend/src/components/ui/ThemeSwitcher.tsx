import clsx from 'clsx';
import { Monitor, Moon, Sun } from 'lucide-react';
import { ThemePreference, useTheme } from '@/lib/theme';

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Automático', icon: Monitor }
];

// Controle segmentado (como no iOS): claro, escuro ou automático pelo sistema.
const ThemeSwitcher = ({ className }: { className?: string }) => {
  const { preference, setPreference } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Tema"
      className={clsx('grid grid-cols-3 gap-0.5 rounded-lg bg-white/[0.05] p-0.5', className)}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            title={label}
            onClick={() => setPreference(value)}
            className={clsx(
              'flex h-8 items-center justify-center gap-1.5 rounded-md text-xs transition-colors',
              active
                ? 'bg-surface-raised font-medium text-text-primary shadow-[0_1px_2px_rgb(0_0_0/0.12)]'
                : 'text-text-secondary hover:text-text-primary'
            )}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            <span>{label === 'Automático' ? 'Auto' : label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default ThemeSwitcher;
