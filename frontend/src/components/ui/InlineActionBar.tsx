import { ReactNode } from 'react';

interface InlineActionBarProps {
  children?: ReactNode;
  actions?: ReactNode;
}

const InlineActionBar = ({ children, actions }: InlineActionBarProps) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <div className="flex min-w-0 items-center gap-2 text-[13px] text-text-secondary">{children}</div>
    {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
  </div>
);

export default InlineActionBar;
