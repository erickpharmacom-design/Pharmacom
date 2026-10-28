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
  <ol className="max-h-[440px] min-w-0 overflow-y-auto border-t border-line">
    {athletes.map((athlete, index) => {
      const visibleBrands = athlete.productBrands.slice(0, 2);
      const extraBrands = athlete.productBrands.length - visibleBrands.length;
      const brandsText = visibleBrands.join(', ') + (extraBrands > 0 ? ` +${extraBrands}` : '');
      const color = colorByAthleteId?.[athlete.athleteId];

      return (
        <li key={athlete.athleteId} className="border-b border-line last:border-b-0">
          <button
            type="button"
            onClick={() => onSelectAthlete?.(athlete)}
            className="flex w-full items-center gap-3 py-3 text-left transition-colors md:hover:bg-white/[0.025]"
          >
            <span className="w-4 shrink-0 text-center text-[13px] tabular-nums text-text-muted">{index + 1}</span>
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: color ?? 'transparent' }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                <p className="truncate text-[15px] font-medium text-text-primary">{athlete.athleteName}</p>
                <PartnerTypeBadge profileType={athlete.profileType} />
                {index === 0 && <span className="shrink-0 text-[12.5px] font-medium text-primary">Líder</span>}
              </div>
              <p className="mt-0.5 truncate text-[13px] tabular-nums text-text-secondary">
                {brandsText && `${brandsText} · `}
                {athlete.leadsCount} lead{athlete.leadsCount !== 1 ? 's' : ''}
                {' · '}
                {athlete.acquisitionSalesCount} aquisiç{athlete.acquisitionSalesCount !== 1 ? 'ões' : 'ão'}
                {' · '}
                {formatPct(athlete.conversionRate)}
              </p>
            </div>
            <p className="shrink-0 text-[15px] font-semibold tabular-nums text-text-primary">
              {formatCurrency(athlete.acquisitionSalesAmount)}
            </p>
          </button>
        </li>
      );
    })}
  </ol>
);

export default AthletePerformanceRanking;
