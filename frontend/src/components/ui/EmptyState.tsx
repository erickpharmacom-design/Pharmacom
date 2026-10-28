import { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

// Estado vazio aberto: ícone discreto, frase curta e a ação que resolve.
const EmptyState = ({ title, description, action }: EmptyStateProps) => (
  <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
    <Inbox className="h-6 w-6 text-text-muted" strokeWidth={1.6} aria-hidden="true" />
    <h3 className="mt-1 text-[15px] font-semibold text-text-primary">{title}</h3>
    {description && <p className="max-w-md text-sm text-text-secondary">{description}</p>}
    {action ? <div className="mt-2">{action}</div> : null}
  </div>
);

export default EmptyState;
