import { ReactNode } from 'react';
import clsx from 'clsx';

interface SectionCardProps {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  padded?: boolean;
}

const SectionCard = ({ title, subtitle, action, children, padded = true }: SectionCardProps) => {
  return (
    <section className="card-surface">
      <div className={clsx('flex flex-col gap-3', padded ? 'p-4 md:p-6' : '')}>
        {(title || subtitle || action) && (
          <div className="flex items-start justify-between gap-4 pb-1">
            <div>
              {title && <h2 className="text-lg font-semibold">{title}</h2>}
              {subtitle && <p className="text-sm text-text-secondary mt-1">{subtitle}</p>}
            </div>
            {action}
          </div>
        )}
        {children}
      </div>
    </section>
  );
};

export default SectionCard;
