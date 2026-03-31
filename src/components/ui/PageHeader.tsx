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
    <div className={clsx('flex flex-col gap-3', compact ? 'pb-2' : 'pb-6')}>
      {breadcrumbs}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-text-secondary mt-1">{description}</p>}
        </div>
        {action && <div className="flex-shrink-0">{action}</div>}
      </div>
    </div>
  );
};

export default PageHeader;
