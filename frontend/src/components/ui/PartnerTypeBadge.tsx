import { Megaphone, Trophy } from 'lucide-react';
import type { PartnerProfileType } from '@/services/athletes.service';

const PARTNER_TYPE_META: Record<PartnerProfileType, { label: string; icon: typeof Trophy; className: string }> = {
  athlete: {
    label: 'Atleta',
    icon: Trophy,
    className: 'text-sky-700 dark:text-sky-300'
  },
  influencer: {
    label: 'Influenciador',
    icon: Megaphone,
    className: 'text-violet-700 dark:text-violet-300'
  }
};

export const getPartnerTypeLabel = (profileType: PartnerProfileType) => PARTNER_TYPE_META[profileType].label;

interface PartnerTypeBadgeProps {
  profileType: PartnerProfileType;
  className?: string;
}

// Tipo do parceiro: ícone + texto colorido, sem caixa.
const PartnerTypeBadge = ({ profileType, className }: PartnerTypeBadgeProps) => {
  const meta = PARTNER_TYPE_META[profileType];
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[12px] leading-4 ${meta.className} ${className ?? ''}`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {meta.label}
    </span>
  );
};

export default PartnerTypeBadge;
