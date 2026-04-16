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
    <div className={clsx('flex flex-col gap-3', compact ? 'pb-2' : 'pb-4 sm:pb-6')}>
      {breadcrumbs}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-text-secondary sm:text-base">{description}</p>}
        </div>
        {action && <div className="w-full sm:w-auto sm:flex-shrink-0">{action}</div>}
      </div>
    </div>
  );
};

export default PageHeader;
