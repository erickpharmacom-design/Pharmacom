import { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

const EmptyState = ({ title, description, action }: EmptyStateProps) => (
  <div className="flex flex-col items-center justify-center text-center gap-3 py-10 bg-white/5 rounded-2xl border border-dashed border-white/10">
    <div className="h-12 w-12 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
      <Inbox className="h-6 w-6" />
    </div>
    <h3 className="text-lg font-semibold">{title}</h3>
    {description && <p className="text-text-secondary max-w-xl">{description}</p>}
    {action}
  </div>
);

export default EmptyState;
