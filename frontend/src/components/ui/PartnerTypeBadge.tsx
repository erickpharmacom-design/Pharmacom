import { Megaphone, Trophy } from 'lucide-react';
import type { PartnerProfileType } from '@/services/athletes.service';

const PARTNER_TYPE_META: Record<PartnerProfileType, { label: string; icon: typeof Trophy; className: string }> = {
  athlete: {
    label: 'Atleta',
    icon: Trophy,
    className: 'border-sky-400/30 bg-sky-500/10 text-sky-200'
  },
  influencer: {
    label: 'Influenciador',
    icon: Megaphone,
    className: 'border-violet-400/30 bg-violet-500/10 text-violet-200'
  }
};

export const getPartnerTypeLabel = (profileType: PartnerProfileType) => PARTNER_TYPE_META[profileType].label;

interface PartnerTypeBadgeProps {
  profileType: PartnerProfileType;
  className?: string;
}

const PartnerTypeBadge = ({ profileType, className }: PartnerTypeBadgeProps) => {
  const meta = PARTNER_TYPE_META[profileType];
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium leading-none ${meta.className} ${className ?? ''}`}
    >
      <Icon className="h-3 w-3" />
      {meta.label}
    </span>
  );
};

export default PartnerTypeBadge;
