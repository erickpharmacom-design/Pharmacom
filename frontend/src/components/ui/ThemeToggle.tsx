import { Moon, Sun } from 'lucide-react';
import clsx from 'clsx';
import { useTheme } from '@/lib/theme';

interface ThemeToggleProps {
  className?: string;
  /** Conteúdo ao lado do ícone (ex.: rótulo que aparece com o menu aberto). */
  children?: React.ReactNode;
}

// Um botão: sol no tema claro, lua no escuro; clicar alterna.
const ThemeToggle = ({ className, children }: ThemeToggleProps) => {
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Mudar para o tema claro' : 'Mudar para o tema escuro';
  const Icon = isDark ? Moon : Sun;

  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className={clsx(className)}>
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
      {children}
    </button>
  );
};

export default ThemeToggle;
