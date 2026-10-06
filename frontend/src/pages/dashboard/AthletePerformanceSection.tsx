import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, Medal, RefreshCw } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import Tabs from '@/components/ui/Tabs';
import {
  getAthleteAcquisitionSales,
  getAthletesPerformance,
  type AthleteAcquisitionSale,
  type AthletePerformanceRecord,
  type PartnerProfileType,
} from '@/services/athletes.service';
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
  <div className="min-w-0 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-center">
    <p className="whitespace-nowrap text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
      {label}
    </p>
    <p className="mt-1 truncate text-[14px] font-semibold tabular-nums text-white">{value}</p>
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
  const [athletes, setAthletes] = useState<AthletePerformanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('');

  const [selectedAthleteId, setSelectedAthleteId] = useState<string | null>(null);
  const [acquisitionSales, setAcquisitionSales] = useState<AthleteAcquisitionSale[]>([]);
  const [salesLoaded, setSalesLoaded] = useState(false);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesError, setSalesError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void getAthletesPerformance()
      .then((records) => {
        if (cancelled) return;
        setAthletes(records);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setAthletes([]);
        setError(
          loadError instanceof Error ? loadError.message : 'Não foi possível carregar o desempenho dos parceiros.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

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
        <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title="Expandir performance por parceiros"
            className="flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left transition hover:bg-white/[0.02]"
          >
            <span className="flex items-center gap-2">
              <Medal className="h-4 w-4 text-amber-300/70" />
              <span className="text-[13px] font-semibold text-white/90">Performance por parceiros</span>
            </span>
            {!loading && !error && athletes.length > 0 && (
              <span className="hidden text-[11px] text-text-secondary/55 sm:inline">
                {totals.totalPartners} parceiro{totals.totalPartners !== 1 ? 's' : ''}
                {' · '}
                <span className="tabular-nums text-amber-100/90">{formatCurrency(totals.totalAmount)}</span> em aquisições
                {leader && (
                  <>
                    {' · '}
                    Líder: <span className="font-semibold text-white/85">{leader.athleteName}</span>
                  </>
                )}
              </span>
            )}
            <span className="ml-auto flex items-center gap-1 text-[10px] text-text-secondary/45">
              <span className="hidden sm:inline">expandir</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </span>
          </button>
        </section>
        {detailPanel}
      </>
    );
  }

  return (
    <>
      <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.05] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <Medal className="h-4 w-4 text-amber-300/70" />
            <h2 className="text-[15px] font-semibold text-white">Performance por parceiros</h2>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Minimizar performance por parceiros"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <ChevronDown className="h-3.5 w-3.5 rotate-180" />
          </button>
        </div>

        {loading ? (
          <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[minmax(0,220px)_1fr]">
            <div className="mx-auto h-[168px] w-[168px] animate-pulse rounded-full bg-white/[0.035]" />
            <div className="space-y-2.5">
              {Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="h-16 animate-pulse rounded-xl bg-white/[0.035]" />
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2.5 px-5 py-8 text-center">
            <p className="text-xs text-rose-200/60">{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((current) => current + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] px-2.5 py-1.5 text-[10px] font-medium text-text-secondary/50 transition hover:border-white/[0.13] hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              Tentar novamente
            </button>
          </div>
        ) : athletes.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-xs text-text-secondary/40">Ainda não há dados de aquisição por parceiros.</p>
            <p className="mt-1 text-[11px] text-text-secondary/30">
              Os resultados aparecerão após vendas serem atribuídas aos parceiros.
            </p>
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <div className="max-w-full overflow-x-auto overscroll-x-contain">
              <Tabs
                value={viewMode}
                onChange={(value) => setViewMode(value as ViewMode)}
                dense
                items={[
                  { value: '', label: 'Todos', count: totals.totalPartners },
                  { value: 'athlete', label: 'Atletas', count: typeBreakdown.athlete.totalPartners },
                  { value: 'influencer', label: 'Influenciadores', count: typeBreakdown.influencer.totalPartners },
                  { value: 'compare', label: 'Comparar' },
                ]}
              />
            </div>

            {viewMode !== 'compare' && (
              <p className="mt-2.5 text-[10.5px] text-text-secondary/40">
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

            {viewMode === 'compare' ? (
              <div className="mt-4">
                <AthletePartnerComparison
                  athleteTotals={typeBreakdown.athlete}
                  influencerTotals={typeBreakdown.influencer}
                  athletePartners={partnersByType.athlete}
                  influencerPartners={partnersByType.influencer}
                />
              </div>
            ) : visibleAthletes.length === 0 ? (
              <p className="py-8 text-center text-[11px] text-text-secondary/40">
                Nenhum parceiro do tipo selecionado.
              </p>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <MiniStat label="Parceiros" value={String(visibleTotals.totalPartners)} />
                  <MiniStat label="Leads" value={visibleTotals.totalLeads.toLocaleString('pt-BR')} />
                  <MiniStat label="Aquisições" value={visibleTotals.totalAcquisitions.toLocaleString('pt-BR')} />
                  <MiniStat label="Conversão geral" value={formatPct(visibleTotals.overallConversionRate)} />
                </div>

                <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,220px)_1fr] md:items-start">
                  {chartSlices.length > 0 ? (
                    <AthletePerformanceChart slices={chartSlices} totalValue={visibleTotals.totalAmount} />
                  ) : (
                    <div className="flex h-[168px] items-center justify-center text-center text-[11px] text-text-secondary/40">
                      Sem valores de aquisição para exibir no gráfico.
                    </div>
                  )}
                  <AthletePerformanceRanking
                    athletes={visibleAthletes}
                    colorByAthleteId={colorByAthleteId}
                    onSelectAthlete={(athlete) => setSelectedAthleteId(athlete.athleteId)}
                  />
                </div>

                <p className="mt-3 text-center text-[10px] text-text-secondary/35">
                  Clique no nome de um parceiro para ver clientes e produtos das vendas atribuídas a ele.
                </p>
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
