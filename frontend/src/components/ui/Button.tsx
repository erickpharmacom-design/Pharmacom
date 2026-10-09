import { ButtonHTMLAttributes, forwardRef } from 'react';
import clsx from 'clsx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Só ícone: botão quadrado. Exige aria-label. */
  iconOnly?: boolean;
}

// Um acento só (azul Pharmacom) para a ação principal; o resto é discreto.
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-[#04121F] hover:bg-[#4DBAFF] active:bg-primary-dark',
  secondary: 'bg-white/[0.06] text-text-primary hover:bg-white/[0.1]',
  ghost: 'text-text-secondary hover:bg-white/[0.06] hover:text-text-primary',
  danger: 'text-danger hover:bg-danger/10'
};

const SIZES: Record<Size, { base: string; icon: string }> = {
  sm: { base: 'h-8 px-3 text-[13px] gap-1.5', icon: 'h-8 w-8' },
  md: { base: 'h-10 px-4 text-sm gap-2', icon: 'h-10 w-10' }
};

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'secondary', size = 'md', iconOnly = false, className, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        iconOnly ? SIZES[size].icon : SIZES[size].base,
        className
      )}
      {...props}
    />
  )
);

Button.displayName = 'Button';

export default Button;
