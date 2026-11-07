import { Globe, Handshake, Megaphone, MonitorPlay, Trophy } from 'lucide-react';
import { PARTNER_TYPE_LABELS, type PartnerProfileType } from '@/services/athletes.service';

const PARTNER_TYPE_META: Record<PartnerProfileType, { icon: typeof Trophy; className: string }> = {
  athlete: { icon: Trophy, className: 'text-sky-700 dark:text-sky-300' },
  influencer: { icon: Megaphone, className: 'text-violet-700 dark:text-violet-300' },
  ads: { icon: MonitorPlay, className: 'text-amber-700 dark:text-amber-300' },
  site: { icon: Globe, className: 'text-emerald-700 dark:text-emerald-300' },
  affiliate: { icon: Handshake, className: 'text-rose-700 dark:text-rose-300' }
};

export const getPartnerTypeLabel = (profileType: PartnerProfileType) => PARTNER_TYPE_LABELS[profileType].label;
export const getPartnerTypeIcon = (profileType: PartnerProfileType) => PARTNER_TYPE_META[profileType].icon;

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
      {PARTNER_TYPE_LABELS[profileType].label}
    </span>
  );
};

export default PartnerTypeBadge;
