import { ReactNode } from 'react';
import clsx from 'clsx';

interface PageHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  breadcrumbs?: ReactNode;
  compact?: boolean;
}

// No celular, título grande como no iOS (34px, negrito); ao rolar, ele "sobe" para a barra do
// topo (AppTopbar observa o data-large-title). No desktop, título de página normal.
const PageHeader = ({ title, description, action, breadcrumbs, compact }: PageHeaderProps) => {
  return (
    <div className={clsx('flex flex-col gap-3', compact ? 'pb-0' : 'pb-1 sm:pb-2')}>
      {breadcrumbs}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h1
            data-large-title
            className="text-[2.125rem] font-bold leading-[1.15] tracking-[-0.025em] text-text-primary sm:text-[1.75rem] sm:font-semibold sm:tracking-[-0.015em]"
          >
            {title}
          </h1>
          {description && <p className="mt-1 max-w-[62ch] break-words text-[15px] text-text-secondary sm:text-sm">{description}</p>}
        </div>
        {action && <div className="w-full min-w-0 sm:w-auto sm:flex-shrink-0">{action}</div>}
      </div>
    </div>
  );
};

export default PageHeader;
