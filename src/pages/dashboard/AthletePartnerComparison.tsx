import { Megaphone, Trophy } from 'lucide-react';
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
  <div className="min-w-0 rounded-md border border-white/[0.05] bg-white/[0.015] px-2 py-1.5 text-center">
    <p className="whitespace-nowrap text-[8px] font-semibold uppercase tracking-[0.06em] text-text-secondary/40">
      {label}
    </p>
    <p className="mt-0.5 truncate text-[12px] font-semibold tabular-nums text-white">{value}</p>
  </div>
);

interface GroupCardProps {
  icon: typeof Trophy;
  label: string;
  accentClassName: string;
  totals: ComparisonTotals;
  slices: AthleteChartSlice[];
}

const GroupCard = ({ icon: Icon, label, accentClassName, totals, slices }: GroupCardProps) => (
  <div className={`rounded-xl border p-3 ${accentClassName}`}>
    <div className="flex items-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <p className="truncate text-[12px] font-semibold">{label}</p>
      <span className="ml-auto shrink-0 text-[10px] text-text-secondary/45">
        {totals.totalPartners} parceiro{totals.totalPartners !== 1 ? 's' : ''}
      </span>
    </div>

    <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
      {totals.totalAmount > 0 && (
        <AthletePerformanceChart slices={slices} totalValue={totals.totalAmount} size="compact" />
      )}
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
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
    <div className="space-y-3">
      <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto_1fr]">
        <GroupCard
          icon={Trophy}
          label="Atletas"
          accentClassName="border-sky-400/20 bg-sky-500/[0.04] text-sky-100/90"
          totals={athleteTotals}
          slices={buildGroupSlices(athletePartners)}
        />

        <span className="hidden text-center text-[11px] font-semibold text-text-secondary/30 sm:block">×</span>

        <GroupCard
          icon={Megaphone}
          label="Influenciadores"
          accentClassName="border-violet-400/20 bg-violet-500/[0.04] text-violet-100/90"
          totals={influencerTotals}
          slices={buildGroupSlices(influencerPartners)}
        />
      </div>

      {combinedAmount > 0 && (
        <div>
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.05]">
            <div className="h-full bg-sky-400/70" style={{ width: `${athletePct}%` }} />
            <div className="h-full bg-violet-400/70" style={{ width: `${influencerPct}%` }} />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-text-secondary/45">
            <span>Atletas {formatPct(athletePct)}</span>
            <span>Influenciadores {formatPct(influencerPct)}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default AthletePartnerComparison;
