import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import Button from '@/components/ui/Button';
import {
  getAthleteAcquisitionSales,
  type AthleteAcquisitionSale,
  type AthletePerformanceRecord,
  type PartnerProfileType,
} from '@/services/athletes.service';
import { errorMessage, useAthletesPerformance } from './dashboardQueries';
import { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import { formatCurrency } from '@/utils/format';
import AthletePerformanceChart, { type AthleteChartSlice } from './AthletePerformanceChart';
import AthletePerformanceRanking from './AthletePerformanceRanking';
import AthleteAcquisitionDetailPanel from './AthleteAcquisitionDetailPanel';
import AthletePartnerComparison from './AthletePartnerComparison';
import { ATHLETE_CHART_COLORS, ATHLETE_CHART_OTHERS_COLOR } from './athleteChartColors';

type ViewMode = '' | PartnerProfileType | 'compare';

const MAX_INDIVIDUAL_SLICES = 7;

const formatPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

const MiniStat = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0 sm:border-l sm:border-line sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
    <p className="truncate text-[13px] text-text-secondary">{label}</p>
    <p className="mt-1 truncate text-xl font-semibold tabular-nums text-text-primary">{value}</p>
  </div>
);

const computeTotals = (records: AthletePerformanceRecord[]) => {
  const totalLeads = records.reduce((sum, record) => sum + record.leadsCount, 0);
  const totalAcquisitions = records.reduce((sum, record) => sum + record.acquisitionSalesCount, 0);
  const totalAmount = records.reduce((sum, record) => sum + record.acquisitionSalesAmount, 0);

  return {
    totalPartners: records.length,
    totalLeads,
    totalAcquisitions,
    totalAmount,
    overallConversionRate: totalLeads > 0 ? (totalAcquisitions / totalLeads) * 100 : 0,
  };
};

const AthletePerformanceSection = () => {
  const [collapsed, setCollapsed] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('');

  const [selectedAthleteId, setSelectedAthleteId] = useState<string | null>(null);
  const [acquisitionSales, setAcquisitionSales] = useState<AthleteAcquisitionSale[]>([]);
  const [salesLoaded, setSalesLoaded] = useState(false);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesError, setSalesError] = useState<string | null>(null);

  const { data: athletesData, isPending: loading, error: queryError, refetch } = useAthletesPerformance();
  const athletes: AthletePerformanceRecord[] = useMemo(() => athletesData ?? [], [athletesData]);
  const error = queryError && !athletesData
    ? errorMessage(queryError, 'Não foi possível carregar o desempenho dos parceiros.')
    : null;

  const loadAcquisitionSales = useCallback(() => {
    setSalesLoading(true);
    setSalesError(null);

    void getAthleteAcquisitionSales()
      .then((records) => {
        setAcquisitionSales(records);
        setSalesLoaded(true);
      })
      .catch((loadError) => {
        setSalesError(
          loadError instanceof Error ? loadError.message : 'Não foi possível carregar as vendas do parceiro.'
        );
      })
      .finally(() => setSalesLoading(false));
  }, []);

  useEffect(() => {
    if (selectedAthleteId && !salesLoaded && !salesLoading) {
      loadAcquisitionSales();
    }
  }, [selectedAthleteId, salesLoaded, salesLoading, loadAcquisitionSales]);

  const totals = useMemo(() => computeTotals(athletes), [athletes]);

  const partnersByType = useMemo(
    () => ({
      athlete: athletes.filter((athlete) => athlete.profileType === 'athlete'),
      influencer: athletes.filter((athlete) => athlete.profileType === 'influencer'),
    }),
    [athletes]
  );

  const typeBreakdown = useMemo(
    () => ({
      athlete: computeTotals(partnersByType.athlete),
      influencer: computeTotals(partnersByType.influencer),
    }),
    [partnersByType]
  );

  const activeTypeFilter = viewMode === 'athlete' || viewMode === 'influencer' ? viewMode : '';

  const visibleAthletes = useMemo(
    () => (activeTypeFilter ? athletes.filter((athlete) => athlete.profileType === activeTypeFilter) : athletes),
    [athletes, activeTypeFilter]
  );

  const visibleTotals = useMemo(() => computeTotals(visibleAthletes), [visibleAthletes]);

  const sliceGroups = useMemo(() => {
    const overflow = visibleAthletes.length > MAX_INDIVIDUAL_SLICES + 1;
    return {
      individual: overflow ? visibleAthletes.slice(0, MAX_INDIVIDUAL_SLICES) : visibleAthletes,
      rest: overflow ? visibleAthletes.slice(MAX_INDIVIDUAL_SLICES) : [],
    };
  }, [visibleAthletes]);

  const colorByAthleteId = useMemo(() => {
    if (visibleTotals.totalAmount <= 0) return {};

    const map: Record<string, string> = {};
    sliceGroups.individual.forEach((athlete, index) => {
      map[athlete.athleteId] = ATHLETE_CHART_COLORS[index % ATHLETE_CHART_COLORS.length];
    });
    sliceGroups.rest.forEach((athlete) => {
      map[athlete.athleteId] = ATHLETE_CHART_OTHERS_COLOR;
    });
    return map;
  }, [sliceGroups, visibleTotals.totalAmount]);

  const chartSlices = useMemo<AthleteChartSlice[]>(() => {
    if (!visibleAthletes.length || visibleTotals.totalAmount <= 0) return [];

    const slices: AthleteChartSlice[] = sliceGroups.individual.map((athlete) => ({
      id: athlete.athleteId,
      label: athlete.athleteName,
      profileTypeLabel: getPartnerTypeLabel(athlete.profileType),
      value: athlete.acquisitionSalesAmount,
      pct: (athlete.acquisitionSalesAmount / visibleTotals.totalAmount) * 100,
      color: colorByAthleteId[athlete.athleteId],
    }));

    if (sliceGroups.rest.length) {
      const restValue = sliceGroups.rest.reduce((sum, athlete) => sum + athlete.acquisitionSalesAmount, 0);
      slices.push({
        id: 'others',
        label: `Outros (${sliceGroups.rest.length})`,
        value: restValue,
        pct: (restValue / visibleTotals.totalAmount) * 100,
        color: ATHLETE_CHART_OTHERS_COLOR,
      });
    }

    return slices.filter((slice) => slice.value > 0);
  }, [visibleAthletes.length, sliceGroups, colorByAthleteId, visibleTotals.totalAmount]);

  const leader = athletes[0] ?? null;
  const selectedAthlete = athletes.find((athlete) => athlete.athleteId === selectedAthleteId) ?? null;
  const selectedAthleteSales = useMemo(
    () => (selectedAthleteId ? acquisitionSales.filter((sale) => sale.athleteId === selectedAthleteId) : []),
    [acquisitionSales, selectedAthleteId]
  );

  const detailPanel = (
    <AnimatePresence>
      {selectedAthlete && (
        <AthleteAcquisitionDetailPanel
          key={selectedAthlete.athleteId}
          athlete={selectedAthlete}
          sales={selectedAthleteSales}
          loading={salesLoading}
          error={salesError}
          onRetry={loadAcquisitionSales}
          onClose={() => setSelectedAthleteId(null)}
        />
      )}
    </AnimatePresence>
  );

  if (collapsed) {
    return (
      <>
        <section className="border-t border-line">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title="Expandir performance por parceiros"
            aria-expanded={false}
            className="group flex min-h-[56px] w-full items-center gap-3 py-3 text-left"
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-[15px] font-semibold text-text-primary">Performance por parceiros</span>
              {!loading && !error && athletes.length > 0 && (
                <span className="text-[13px] text-text-secondary">
                  {totals.totalPartners} parceiro{totals.totalPartners !== 1 ? 's' : ''}
                  {' · '}
                  <span className="tabular-nums text-text-primary">{formatCurrency(totals.totalAmount)}</span> em aquisições
                  {leader && (
                    <span className="hidden sm:inline">
                      {' · '}
                      Líder: <span className="font-medium text-text-primary">{leader.athleteName}</span>
                    </span>
                  )}
                </span>
              )}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
          </button>
        </section>
        {detailPanel}
      </>
    );
  }

  const viewItems: { value: ViewMode; label: string; count?: number }[] = [
    { value: '', label: 'Todos', count: totals.totalPartners },
    { value: 'athlete', label: 'Atletas', count: typeBreakdown.athlete.totalPartners },
    { value: 'influencer', label: 'Influenciadores', count: typeBreakdown.influencer.totalPartners },
    { value: 'compare', label: 'Comparar' },
  ];

  return (
    <>
      <section className="border-t border-line pb-8">
        <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Minimizar performance por parceiros"
            aria-expanded
            className="group flex min-w-0 items-center gap-2 py-1 text-left"
          >
            <h2 className="truncate text-[15px] font-semibold text-text-primary">Performance por parceiros</h2>
            <ChevronDown className="h-4 w-4 shrink-0 rotate-180 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
          </button>
        </div>

        {loading ? (
          <div className="grid gap-6 md:grid-cols-[minmax(0,220px)_1fr]" aria-busy="true" aria-label="Carregando parceiros">
            <div className="mx-auto h-[168px] w-[168px] animate-pulse rounded-full bg-white/[0.04]" />
            <div>
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 border-b border-line py-4 last:border-b-0">
                  <span className="h-3.5 w-1/3 animate-pulse rounded bg-white/[0.06]" />
                  <span className="ml-auto h-3.5 w-20 animate-pulse rounded bg-white/[0.05]" />
                </div>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-sm text-danger">{error}</p>
            <Button variant="ghost" size="sm" onClick={() => void refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </div>
        ) : athletes.length === 0 ? (
          <div className="py-6">
            <p className="text-sm text-text-secondary">Ainda não há dados de aquisição por parceiros.</p>
            <p className="mt-1 text-[13px] text-text-muted">
              Os resultados aparecerão após vendas serem atribuídas aos parceiros.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="-mx-4 flex min-w-0 items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Tipo de parceiro">
                {viewItems.map((item) => (
                  <button
                    key={item.value || 'all'}
                    type="button"
                    role="radio"
                    aria-checked={viewMode === item.value}
                    onClick={() => setViewMode(item.value)}
                    className={clsx(
                      'h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
                      viewMode === item.value
                        ? 'bg-white/[0.08] font-medium text-text-primary'
                        : 'text-text-secondary hover:text-text-primary'
                    )}
                  >
                    {item.label}
                    {item.count !== undefined && (
                      <span className="ml-1.5 tabular-nums text-text-muted">{item.count}</span>
                    )}
                  </button>
                ))}
              </div>

              {viewMode !== 'compare' && (
                <p className="text-[12.5px] tabular-nums text-text-muted">
                  {typeBreakdown.athlete.totalPartners} atleta{typeBreakdown.athlete.totalPartners !== 1 ? 's' : ''}
                  {' · '}
                  {formatCurrency(typeBreakdown.athlete.totalAmount)}
                  {'  —  '}
                  {typeBreakdown.influencer.totalPartners} influenciador
                  {typeBreakdown.influencer.totalPartners !== 1 ? 'es' : ''}
                  {' · '}
                  {formatCurrency(typeBreakdown.influencer.totalAmount)}
                </p>
              )}
            </div>

            {viewMode === 'compare' ? (
              <AthletePartnerComparison
                athleteTotals={typeBreakdown.athlete}
                influencerTotals={typeBreakdown.influencer}
                athletePartners={partnersByType.athlete}
                influencerPartners={partnersByType.influencer}
              />
            ) : visibleAthletes.length === 0 ? (
              <p className="py-6 text-sm text-text-secondary">Nenhum parceiro do tipo selecionado.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
                  <MiniStat label="Parceiros" value={String(visibleTotals.totalPartners)} />
                  <MiniStat label="Leads" value={visibleTotals.totalLeads.toLocaleString('pt-BR')} />
                  <MiniStat label="Aquisições" value={visibleTotals.totalAcquisitions.toLocaleString('pt-BR')} />
                  <MiniStat label="Conversão geral" value={formatPct(visibleTotals.overallConversionRate)} />
                </div>

                <div className="grid gap-8 md:grid-cols-[minmax(0,220px)_1fr] md:items-start">
                  {chartSlices.length > 0 ? (
                    <AthletePerformanceChart slices={chartSlices} totalValue={visibleTotals.totalAmount} />
                  ) : (
                    <div className="flex h-[168px] items-center justify-center text-center text-[13px] text-text-secondary">
                      Sem valores de aquisição para exibir no gráfico.
                    </div>
                  )}
                  <div className="min-w-0">
                    <AthletePerformanceRanking
                      athletes={visibleAthletes}
                      colorByAthleteId={colorByAthleteId}
                      onSelectAthlete={(athlete) => setSelectedAthleteId(athlete.athleteId)}
                    />
                    <p className="mt-3 text-[12.5px] text-text-muted">
                      Toque no nome de um parceiro para ver clientes e produtos das vendas atribuídas a ele.
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </section>
      {detailPanel}
    </>
  );
};

export default AthletePerformanceSection;
