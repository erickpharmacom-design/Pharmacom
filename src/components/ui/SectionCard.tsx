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

const SectionCard = ({ title, subtitle, action, children, padded = true, className }: SectionCardProps) => {
  return (
    <section className={clsx('card-surface', className)}>
      <div className={clsx('flex min-w-0 flex-col gap-3', padded ? 'p-3 sm:p-4 md:p-6' : '')}>
        {(title || subtitle || action) && (
          <div className="flex flex-col gap-3 border-b border-white/10 pb-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0">
              {title && <h2 className="text-base font-semibold tracking-tight text-white sm:text-lg">{title}</h2>}
              {subtitle && <p className="mt-1 text-sm text-text-secondary">{subtitle}</p>}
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
