import { LucideIcon } from 'lucide-react';
import clsx from 'clsx';

interface QuickActionCardProps {
  title: string;
  description?: string;
  icon: LucideIcon;
  onClick?: () => void;
}

const QuickActionCard = ({ title, description, icon: Icon, onClick }: QuickActionCardProps) => (
  <button
    onClick={onClick}
    className="card-surface w-full text-left p-4 rounded-2xl border border-white/5 hover:border-primary/40 transition group"
  >
    <div className="flex items-center gap-3">
      <div className="h-10 w-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center group-hover:glow-ring transition">
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="font-semibold">{title}</p>
        {description && <p className="text-sm text-text-secondary">{description}</p>}
      </div>
    </div>
  </button>
);

export default QuickActionCard;
