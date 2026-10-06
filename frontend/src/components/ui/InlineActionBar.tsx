import { ReactNode } from 'react';

interface InlineActionBarProps {
  children?: ReactNode;
  actions?: ReactNode;
}

const InlineActionBar = ({ children, actions }: InlineActionBarProps) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex items-center gap-2 text-text-secondary text-sm">{children}</div>
    {actions && <div className="flex items-center gap-2">{actions}</div>}
  </div>
);

export default InlineActionBar;
