import { LucideIcon } from 'lucide-react';

interface QuickActionCardProps {
  title: string;
  description?: string;
  icon: LucideIcon;
  onClick?: () => void;
}

// Atalho em linha (sem caixa): ícone na cor de destaque, título e descrição.
const QuickActionCard = ({ title, description, icon: Icon, onClick }: QuickActionCardProps) => (
  <button
    type="button"
    onClick={onClick}
    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
  >
    <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
    <span className="min-w-0">
      <span className="block text-sm font-medium text-text-primary">{title}</span>
      {description && <span className="block text-[13px] text-text-secondary">{description}</span>}
    </span>
  </button>
);

export default QuickActionCard;
