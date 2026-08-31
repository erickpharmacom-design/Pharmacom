import { Crown } from 'lucide-react';
import { motion } from 'motion/react';
import PartnerTypeBadge from '@/components/ui/PartnerTypeBadge';
import type { AthletePerformanceRecord } from '@/services/athletes.service';
import { formatCurrency } from '@/utils/format';

interface AthletePerformanceRankingProps {
  athletes: AthletePerformanceRecord[];
  colorByAthleteId?: Record<string, string>;
  onSelectAthlete?: (athlete: AthletePerformanceRecord) => void;
}

const formatPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

const AthletePerformanceRanking = ({ athletes, colorByAthleteId, onSelectAthlete }: AthletePerformanceRankingProps) => (
  <div className="max-h-[280px] min-w-0 divide-y divide-white/[0.045] overflow-y-auto pr-1">
    {athletes.map((athlete, index) => {
      const visibleBrands = athlete.productBrands.slice(0, 2);
      const extraBrands = athlete.productBrands.length - visibleBrands.length;
      const brandsText = visibleBrands.join(', ') + (extraBrands > 0 ? ` +${extraBrands}` : '');
      const color = colorByAthleteId?.[athlete.athleteId];

      return (
        <motion.button
          key={athlete.athleteId}
          type="button"
          onClick={() => onSelectAthlete?.(athlete)}
          whileHover={{ x: 2 }}
          whileTap={{ scale: 0.99 }}
          className="flex w-full items-center gap-2.5 py-2 text-left transition hover:bg-white/[0.025]"
        >
          <span className="w-4 shrink-0 text-center text-[11px] font-bold tabular-nums text-text-secondary/35">
            {index + 1}
          </span>
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color ?? 'transparent' }}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[12.5px] font-semibold text-white/90">{athlete.athleteName}</p>
              <PartnerTypeBadge profileType={athlete.profileType} />
              {index === 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-1.5 py-[1px] text-[9px] font-semibold uppercase tracking-[0.05em] text-amber-200/90 ring-1 ring-inset ring-amber-500/20">
                  <Crown className="h-2.5 w-2.5" />
                  Líder
                </span>
              )}
            </div>
            <p className="truncate text-[10.5px] text-text-secondary/45">
              {brandsText && `${brandsText} · `}
              {athlete.leadsCount} lead{athlete.leadsCount !== 1 ? 's' : ''}
              {' · '}
              {athlete.acquisitionSalesCount} aquisiç{athlete.acquisitionSalesCount !== 1 ? 'ões' : 'ão'}
              {' · '}
              {formatPct(athlete.conversionRate)}
            </p>
          </div>
          <p className="shrink-0 text-[13px] font-bold tabular-nums text-primary">
            {formatCurrency(athlete.acquisitionSalesAmount)}
          </p>
        </motion.button>
      );
    })}
  </div>
);

export default AthletePerformanceRanking;
