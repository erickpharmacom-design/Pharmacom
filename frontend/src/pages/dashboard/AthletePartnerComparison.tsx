import type { AthletePerformanceRecord } from '@/services/athletes.service';
import { formatCurrency } from '@/utils/format';
import AthletePerformanceChart, { type AthleteChartSlice } from './AthletePerformanceChart';
import { ATHLETE_CHART_COLORS, ATHLETE_CHART_OTHERS_COLOR } from './athleteChartColors';

interface ComparisonTotals {
  totalPartners: number;
  totalLeads: number;
  totalAcquisitions: number;
  totalAmount: number;
  overallConversionRate: number;
}

interface AthletePartnerComparisonProps {
  athleteTotals: ComparisonTotals;
  influencerTotals: ComparisonTotals;
  athletePartners: AthletePerformanceRecord[];
  influencerPartners: AthletePerformanceRecord[];
}

const MAX_GROUP_SLICES = 6;

const formatPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

const buildGroupSlices = (records: AthletePerformanceRecord[]): AthleteChartSlice[] => {
  const totalAmount = records.reduce((sum, record) => sum + record.acquisitionSalesAmount, 0);
  if (!records.length || totalAmount <= 0) return [];

  const overflow = records.length > MAX_GROUP_SLICES + 1;
  const individual = overflow ? records.slice(0, MAX_GROUP_SLICES) : records;
  const rest = overflow ? records.slice(MAX_GROUP_SLICES) : [];

  const slices: AthleteChartSlice[] = individual.map((record, index) => ({
    id: record.athleteId,
    label: record.athleteName,
    value: record.acquisitionSalesAmount,
    pct: (record.acquisitionSalesAmount / totalAmount) * 100,
    color: ATHLETE_CHART_COLORS[index % ATHLETE_CHART_COLORS.length],
  }));

  if (rest.length) {
    const restValue = rest.reduce((sum, record) => sum + record.acquisitionSalesAmount, 0);
    slices.push({
      id: 'others',
      label: `Outros (${rest.length})`,
      value: restValue,
      pct: (restValue / totalAmount) * 100,
      color: ATHLETE_CHART_OTHERS_COLOR,
    });
  }

  return slices.filter((slice) => slice.value > 0);
};

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0">
    <p className="truncate text-[12.5px] text-text-secondary">{label}</p>
    <p className="mt-0.5 truncate text-[15px] font-semibold tabular-nums text-text-primary">{value}</p>
  </div>
);

interface GroupProps {
  label: string;
  dotClassName: string;
  totals: ComparisonTotals;
  slices: AthleteChartSlice[];
}

const Group = ({ label, dotClassName, totals, slices }: GroupProps) => (
  <div className="min-w-0">
    <div className="flex items-baseline gap-2">
      <span className={`h-2 w-2 shrink-0 self-center rounded-full ${dotClassName}`} aria-hidden="true" />
      <h3 className="truncate text-[15px] font-semibold text-text-primary">{label}</h3>
      <span className="ml-auto shrink-0 text-[13px] tabular-nums text-text-muted">
        {totals.totalPartners} parceiro{totals.totalPartners !== 1 ? 's' : ''}
      </span>
    </div>

    <div className="mt-4 flex items-center gap-5">
      {totals.totalAmount > 0 && (
        <AthletePerformanceChart slices={slices} totalValue={totals.totalAmount} size="compact" />
      )}
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-5 gap-y-3">
        <Stat label="Leads" value={totals.totalLeads.toLocaleString('pt-BR')} />
        <Stat label="Aquisições" value={totals.totalAcquisitions.toLocaleString('pt-BR')} />
        <Stat label="Valor" value={formatCurrency(totals.totalAmount)} />
        <Stat label="Conversão" value={formatPct(totals.overallConversionRate)} />
      </div>
    </div>
  </div>
);

const AthletePartnerComparison = ({
  athleteTotals,
  influencerTotals,
  athletePartners,
  influencerPartners,
}: AthletePartnerComparisonProps) => {
  const combinedAmount = athleteTotals.totalAmount + influencerTotals.totalAmount;
  const athletePct = combinedAmount > 0 ? (athleteTotals.totalAmount / combinedAmount) * 100 : 50;
  const influencerPct = 100 - athletePct;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-line pt-5 md:grid-cols-2">
        <Group
          label="Atletas"
          dotClassName="bg-primary"
          totals={athleteTotals}
          slices={buildGroupSlices(athletePartners)}
        />
        <div className="border-t border-line pt-6 md:border-l md:border-t-0 md:pl-10 md:pt-0">
          <Group
            label="Influenciadores"
            dotClassName="bg-text-secondary"
            totals={influencerTotals}
            slices={buildGroupSlices(influencerPartners)}
          />
        </div>
      </div>

      {combinedAmount > 0 && (
        <div>
          <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
            <div className="h-full rounded-full bg-primary" style={{ width: `${athletePct}%` }} />
            <div className="h-full rounded-full bg-text-secondary/60" style={{ width: `${influencerPct}%` }} />
          </div>
          <div className="mt-2 flex items-center justify-between text-[12.5px] tabular-nums text-text-secondary">
            <span>Atletas {formatPct(athletePct)}</span>
            <span>Influenciadores {formatPct(influencerPct)}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default AthletePartnerComparison;
