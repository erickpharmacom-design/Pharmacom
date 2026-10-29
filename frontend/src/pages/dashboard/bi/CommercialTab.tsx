import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import type { SellerReportRecord } from '@/services/sellers-report.service';
import { GLASS_DIVIDER } from '@/styles/glass';
import { errorMessage, useSellersReport, useSellersReports } from '../dashboardQueries';
import { brl, brlCompact, capitalize, changePct, monthName, num, pct, share } from './format';
import { monthlyRanges, periodLabel, previousPeriod, type Period } from './period';
import { BarChart, Legend, TooltipRow } from './charts';
import { DeltaChip, ErrorState, KpiCard, Panel, PanelHeader, SkeletonBlock, SkeletonGrid } from './ui';
import { INFO } from './glossary';

const MONTHS = 6;

// ─── Evolução mês a mês de um vendedor ────────────────────────────────────────

const SellerEvolution = ({ seller }: { seller: SellerReportRecord }) => {
  const ranges = useMemo(() => monthlyRanges(MONTHS), []);
  const reports = useSellersReports(ranges);
  const loading = reports.some((report) => report.isPending);
  const failed = reports.find((report) => report.error && !report.data);

  const points = ranges.map((range, index) => {
    const report = reports[index]?.data;
    const row = report?.sellers.find((item) => item.sellerId === seller.sellerId);
    const teamRevenue = report?.totals.revenue ?? 0;
    return {
      ...range,
      revenue: row?.revenue ?? 0,
      sales: row?.sales ?? 0,
      avgTicket: row?.avgTicket ?? 0,
      share: share(row?.revenue ?? 0, teamRevenue)
    };
  });
  const lastIndex = points.length - 1;

  return (
    <div className="mt-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-text-primary">Evolução mês a mês</p>
        <Legend items={[{ label: 'Faturamento', tone: 'primary', style: 'box' }, { label: 'Mês atual (parcial)', tone: 'muted', style: 'dashed' }]} />
      </div>
      {loading ? (
        <SkeletonBlock height={220} />
      ) : failed ? (
        <ErrorState message={errorMessage(failed.error, 'Falha ao carregar a evolução.')} onRetry={() => reports.forEach((report) => void report.refetch())} />
      ) : (
        <BarChart
          ariaLabel={`Faturamento mensal de ${seller.sellerName}`}
          height={220}
          categories={points.map((point) => capitalize(monthName(point.month)))}
          series={[{ key: 'revenue', label: 'Faturamento', tone: 'primary', values: points.map((point) => point.revenue), partialIndex: lastIndex }]}
          yFormat={brlCompact}
          renderTooltip={(index) => {
            const point = points[index];
            const previous = points[index - 1];
            const delta = previous && !point.partial ? changePct(point.revenue, previous.revenue) : null;
            return (
              <>
                <p className="mb-1 text-[12px] text-text-muted">
                  {capitalize(monthName(point.month, true))}
                  {point.partial ? ' · em andamento' : ''}
                </p>
                <TooltipRow tone="primary" label="Faturamento" value={brl(point.revenue)} />
                <TooltipRow label="Vendas" value={num(point.sales)} />
                <TooltipRow label="Ticket médio" value={brl(point.avgTicket)} />
                <TooltipRow label="Participação na equipe" value={pct(point.share)} />
                {delta !== null && (
                  <p className={clsx('mt-1 text-[12px] tabular-nums', delta >= 0 ? 'text-ok' : 'text-danger')}>
                    {delta >= 0 ? '+' : '−'}
                    {pct(Math.abs(delta))} vs mês anterior
                  </p>
                )}
              </>
            );
          }}
        />
      )}
    </div>
  );
};

const SellerDetail = ({
  seller,
  total,
  previous,
  period
}: {
  seller: SellerReportRecord;
  total: number;
  previous: SellerReportRecord | null | undefined;
  period: Period;
}) => (
  <Panel>
    <PanelHeader title={seller.sellerName} subtitle={`${num(seller.rank)}º no ranking · ${periodLabel(period)}`} />
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <KpiCard
        label="Faturamento"
        value={brlCompact(seller.revenue)}
        delta={<DeltaChip value={previous === undefined ? null : changePct(seller.revenue, previous?.revenue ?? 0)} label="vs período anterior" />}
      />
      <KpiCard label="Participação" info={INFO.sellerShare} value={pct(share(seller.revenue, total))} helper="do faturamento da equipe" />
      <KpiCard label="Vendas" info={INFO.sellerSales} value={num(seller.sales)} helper={previous ? `${num(previous.sales)} no período anterior` : undefined} />
      <KpiCard label="Ticket médio" info={INFO.avgTicket} value={brl(seller.avgTicket)} helper={previous ? `${brl(previous.avgTicket)} antes` : undefined} />
    </div>
    <SellerEvolution seller={seller} />
  </Panel>
);

// ─── Aba ──────────────────────────────────────────────────────────────────────

const CommercialTab = ({ period }: { period: Period }) => {
  const prevRange = useMemo(() => previousPeriod(period), [period]);
  const { data, isPending, error, refetch } = useSellersReport(period.startDate, period.endDate);
  const previousReport = useSellersReport(prevRange.startDate, prevRange.endDate);
  const [selected, setSelected] = useState<string | null>(null);

  const sellers = useMemo(() => data?.sellers ?? [], [data]);
  const total = data?.totals.revenue ?? sellers.reduce((sum, seller) => sum + seller.revenue, 0);
  const previousTotal = previousReport.data?.totals.revenue ?? null;
  const active = sellers.filter((seller) => seller.sales > 0);
  const leader = sellers[0] ?? null;

  useEffect(() => {
    if (!sellers.length) setSelected(null);
    else if (!selected || !sellers.some((seller) => seller.sellerId === selected)) setSelected(sellers[0].sellerId);
  }, [sellers, selected]);

  const selectedSeller = sellers.find((seller) => seller.sellerId === selected) ?? null;
  // undefined = período anterior ainda carregando; null = não vendeu no período anterior.
  const previousOf = (sellerId: string) =>
    previousReport.data ? previousReport.data.sellers.find((item) => item.sellerId === sellerId) ?? null : undefined;

  if (isPending) {
    return (
      <div className="space-y-4">
        <SkeletonGrid count={4} className="grid-cols-2 lg:grid-cols-4" />
        <SkeletonBlock height={320} />
      </div>
    );
  }
  if (error && !data) {
    return <ErrorState message={errorMessage(error, 'Falha ao carregar os vendedores.')} onRetry={() => void refetch()} />;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Líder do período"
          info={INFO.leader}
          value={leader ? leader.sellerName : '—'}
          helper={leader ? `${brlCompact(leader.revenue)} · ${pct(share(leader.revenue, total))} da equipe` : 'Nenhuma venda no período'}
        />
        <KpiCard
          label="Equipe vs período anterior"
          info={INFO.teamVsPrevious(periodLabel(prevRange))}
          value={previousTotal === null ? '—' : `${(changePct(total, previousTotal) ?? 0) >= 0 ? '+' : '−'}${pct(Math.abs(changePct(total, previousTotal) ?? 0))}`}
          tone={previousTotal === null || previousTotal === 0 ? 'default' : total >= previousTotal ? 'good' : 'bad'}
          helper={previousTotal !== null ? `${brlCompact(previousTotal)} → ${brlCompact(total)}` : undefined}
        />
        <KpiCard
          label="Média por vendedor"
          info={INFO.avgPerSeller}
          value={active.length ? brlCompact(total / active.length) : '—'}
        />
        <KpiCard label="Vendedores ativos" info={INFO.activeSellers} value={num(active.length)} helper={`de ${num(sellers.length)} no relatório`} />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Panel>
          <PanelHeader
            title="Vendedores"
            subtitle={`${periodLabel(period)} · clique para detalhar`}
            info={INFO.sellersList}
          />
          {sellers.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-text-secondary">Nenhuma venda no período.</p>
          ) : (
            <ul className="space-y-1">
              {sellers.map((seller) => {
                const isActive = seller.sellerId === selected;
                const previous = previousOf(seller.sellerId);
                const delta = previous === undefined ? null : changePct(seller.revenue, previous?.revenue ?? 0);
                return (
                  <li key={seller.sellerId}>
                    <button
                      type="button"
                      onClick={() => setSelected(seller.sellerId)}
                      aria-pressed={isActive}
                      className={clsx('block w-full rounded-lg px-2.5 py-2.5 text-left transition-colors', isActive ? 'bg-primary/[0.08]' : 'hover:bg-white/[0.04]')}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-[14px] text-text-primary">
                          <span className="mr-2 tabular-nums text-text-muted">{seller.rank}</span>
                          {seller.sellerName}
                        </span>
                        <span className="shrink-0 text-[14px] font-medium tabular-nums text-text-primary">{brl(seller.revenue)}</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
                        <div className={clsx('h-full rounded-full bg-primary', selected && !isActive && 'opacity-50')} style={{ width: `${share(seller.revenue, leader?.revenue ?? 1)}%` }} />
                      </div>
                      <div className={clsx('mt-1.5 flex flex-wrap justify-between gap-x-3 text-[12px] tabular-nums text-text-muted')}>
                        <span>
                          {pct(share(seller.revenue, total))} · {num(seller.sales)} {seller.sales === 1 ? 'venda' : 'vendas'} · ticket {brl(seller.avgTicket)}
                        </span>
                        {delta !== null && (
                          <span className={delta >= 0 ? 'text-ok' : 'text-danger'}>
                            {delta >= 0 ? '+' : '−'}
                            {pct(Math.abs(delta))}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className={clsx('mt-3 border-t pt-3 text-[12px] text-text-muted', GLASS_DIVIDER)}>
            Variação comparada com {periodLabel(prevRange)}.
          </p>
        </Panel>

        {selectedSeller ? (
          <SellerDetail seller={selectedSeller} total={total} previous={previousOf(selectedSeller.sellerId)} period={period} />
        ) : (
          <Panel className="flex items-center justify-center">
            <p className="py-8 text-center text-[13px] text-text-secondary">Nenhum vendedor com vendas no período.</p>
          </Panel>
        )}
      </div>
    </div>
  );
};

export default CommercialTab;
