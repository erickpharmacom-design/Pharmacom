import { ReactNode } from 'react';
import clsx from 'clsx';

interface SectionCardProps {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  padded?: boolean;
  className?: string;
}

// Seção aberta (sem caixa): título e conteúdo alinhados à página, separados por espaço.
const SectionCard = ({ title, subtitle, action, children, padded = true, className }: SectionCardProps) => {
  return (
    <section className={clsx('min-w-0', className)}>
      <div className={clsx('flex min-w-0 flex-col gap-4', padded ? 'py-1' : '')}>
        {(title || subtitle || action) && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div className="min-w-0">
              {title && <h2 className="text-[15px] font-semibold text-text-primary">{title}</h2>}
              {subtitle && <p className="mt-0.5 text-[13px] text-text-secondary">{subtitle}</p>}
            </div>
            {action ? <div className="w-full sm:w-auto">{action}</div> : null}
          </div>
        )}
        {children}
      </div>
    </section>
  );
};

export default SectionCard;
