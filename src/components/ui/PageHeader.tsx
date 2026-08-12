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
    <div className={clsx('flex flex-col gap-3', compact ? 'pb-1' : 'pb-3 sm:pb-4')}>
      {breadcrumbs}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white sm:text-[1.65rem]">{title}</h1>
          {description && <p className="mt-1 break-words text-sm text-text-secondary">{description}</p>}
        </div>
        {action && <div className="w-full min-w-0 sm:w-auto sm:flex-shrink-0">{action}</div>}
      </div>
    </div>
  );
};

export default PageHeader;
