import { ReactNode } from 'react';
import clsx from 'clsx';

interface PageHeaderProps {
  title: string;
  description?: string;
  action?: ReactNode;
  breadcrumbs?: ReactNode;
  compact?: boolean;
}

const PageHeader = ({ title, description, action, breadcrumbs, compact }: PageHeaderProps) => {
  return (
    <div className={clsx('flex flex-col gap-3', compact ? 'pb-0' : 'pb-1 sm:pb-2')}>
      {breadcrumbs}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.015em] text-text-primary sm:text-[1.75rem]">{title}</h1>
          {description && <p className="mt-1 max-w-[62ch] break-words text-sm text-text-secondary">{description}</p>}
        </div>
        {action && <div className="w-full min-w-0 sm:w-auto sm:flex-shrink-0">{action}</div>}
      </div>
    </div>
  );
};

export default PageHeader;
