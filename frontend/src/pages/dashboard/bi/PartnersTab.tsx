import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ChevronDown } from 'lucide-react';
import { getPartnerTypeIcon } from '@/components/ui/PartnerTypeBadge';
import { PARTNER_PROFILE_TYPES, PARTNER_TYPE_LABELS, type PartnerProfileType } from '@/services/athletes.service';
import { formatPhoneBR } from '@/utils/format';
import { errorMessage } from '../dashboardQueries';
import { brl, brlCompact, changePct, dayMonth, localIso, num, pct } from './format';

const plural = (count: number, one: string, many: string) => `${num(count)} ${count === 1 ? one : many}`;
import { periodLabel, type Period } from './period';
import { BarChart, HBarList, TooltipRow } from './charts';
import { EmptyState, ErrorState, KpiCard, Panel, PanelHeader, SkeletonBlock, SkeletonGrid, segmentCls } from './ui';
import { summarizePartners, usePartnerStats, type PartnerPeriodStats } from './usePartnerStats';
import { INFO } from './glossary';
import { bucketPartnerResults, defaultGranularity, type Granularity } from './partnerBuckets';
import PartnerResultsPanel from './PartnerResultsPanel';
import { kpiSheet, useExportSheets, type ExportSheet } from './excelExport';

type TypeFilter = 'all' | PartnerProfileType;

// ─── Quem comprou ─────────────────────────────────────────────────────────────

const Buyers = ({ partner, period }: { partner: PartnerPeriodStats; period: Period }) => {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clients = new Set(partner.sales.map((sale) => sale.clientId || sale.clientPhone)).size;
  const Icon = getPartnerTypeIcon(partner.profileType);

  return (
    <Panel>
      <PanelHeader
        title={`Quem comprou com ${partner.name}`}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-x-2">
            <span className="inline-flex items-center gap-1">
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {PARTNER_TYPE_LABELS[partner.profileType].label}
            </span>
            <span>· {periodLabel(period)}</span>
          </span>
        }
      />
      <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: 'Receita', value: brlCompact(partner.revenue) },
          { label: 'Clientes', value: num(clients) },
          { label: 'Leads', value: num(partner.leads) },
          { label: 'Conversão', value: pct(partner.conversion) }
        ].map((item) => (
          <div key={item.label} className="rounded-xl bg-background/60 px-3 py-2.5">
            <dt className="text-[12.5px] text-text-secondary">{item.label}</dt>
            <dd className="mt-0.5 text-[16px] font-semibold tabular-nums text-text-primary">{item.value}</dd>
          </div>
        ))}
      </dl>

      {partner.sales.length === 0 ? (
        <EmptyState>Nenhuma compra atribuída a este parceiro no período.</EmptyState>
      ) : (
        <ul className="max-h-[520px] space-y-2 overflow-y-auto [scrollbar-width:thin]">
          {partner.sales.map((sale) => {
            const expanded = open.has(sale.attributionId);
            return (
              <li key={sale.attributionId} className="rounded-xl border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => toggle(sale.attributionId)}
                  aria-expanded={expanded}
                  className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-text-primary">{sale.clientName || 'Cliente sem nome'}</span>
                    <span className="mt-0.5 block text-[12.5px] tabular-nums text-text-secondary">
                      {formatPhoneBR(sale.clientPhone)} · {dayMonth(sale.saleDate ?? sale.soldAt)} · Pedido #{sale.saleOrderId}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-[14px] font-semibold tabular-nums text-text-primary">{brl(sale.saleAmount)}</span>
                    <ChevronDown className={clsx('h-4 w-4 text-text-muted transition-transform', expanded && 'rotate-180')} />
                  </span>
                </button>
                {expanded && (
                  <div className="space-y-1.5 border-t border-white/[0.06] px-4 py-3">
                    {sale.products.length === 0 ? (
                      <p className="text-[13px] text-text-secondary">Produtos não informados.</p>
                    ) : (
                      sale.products.map((product) => (
                        <div key={product.saleOrderItemId} className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="min-w-0 text-text-primary">
                            {product.productName}
                            <span className="block text-[12px] text-text-muted">
                              {[product.brandName, `Qtd. ${product.quantity}`].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                          <span className="shrink-0 tabular-nums text-text-secondary">
                            {brl(product.lineTotal || product.unitPrice * product.quantity)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};

// ─── Resultado por dia / semana / mês ────────────────────────────────────────

const GRANULARITIES: { id: Granularity; label: string }[] = [
  { id: 'day', label: 'Dia' },
  { id: 'week', label: 'Semana' },
  { id: 'month', label: 'Mês' }
];

const PeriodBreakdown = ({ partners, partner, period }: { partners: PartnerPeriodStats[]; partner: PartnerPeriodStats | null; period: Period }) => {
  const [granularity, setGranularity] = useState<Granularity>(() => defaultGranularity(period.startDate, period.endDate));
  useEffect(() => {
    setGranularity(defaultGranularity(period.startDate, period.endDate));
  }, [period.startDate, period.endDate]);

  const rows = useMemo(() => {
    const source = partner ? [partner] : partners;
    return bucketPartnerResults(
      source.flatMap((item) => item.sales.map((sale) => ({ date: sale.saleDate ?? sale.soldAt ?? '', amount: sale.saleAmount }))),
      source.flatMap((item) => item.leadEntries),
      period.startDate,
      period.endDate,
      granularity
    );
  }, [partners, partner, period.startDate, period.endDate, granularity]);
  const chronological = useMemo(() => [...rows].reverse(), [rows]);
  useExportSheets(
    'partners.breakdown',
    useMemo(
      () => [
        {
          name: 'Resultado por período',
          columns: [
            { label: 'Período', width: 16 },
            { label: 'Início', kind: 'date' as const, width: 12 },
            { label: 'Fim', kind: 'date' as const, width: 12 },
            { label: 'Receita', kind: 'money' as const },
            { label: 'Aquisições', kind: 'int' as const, width: 12 },
            { label: 'Leads', kind: 'int' as const, width: 10 },
            { label: 'Conversão', kind: 'pct' as const, width: 12 },
            { label: 'Parceiro', width: 28 }
          ],
          rows: chronological.map((row) => [
            row.label,
            row.startDate,
            row.endDate,
            row.revenue,
            row.acquisitions,
            row.leads,
            row.leads > 0 ? (row.acquisitions / row.leads) * 100 : null,
            partner ? partner.name : 'Todos os parceiros do filtro'
          ])
        }
      ],
      [chronological, partner]
    )
  );
  // Faixa que termina hoje ainda está em andamento (semana/mês corrente).
  const today = localIso(new Date());
  const lastRow = chronological[chronological.length - 1];
  const partialIndex = granularity !== 'day' && lastRow && period.endDate === today && lastRow.endDate === today ? chronological.length - 1 : null;

  return (
    <Panel>
      <PanelHeader
        title="Resultado por período"
        subtitle={`${partner ? partner.name : 'Todos os parceiros do filtro'} · ${periodLabel(period)}`}
        action={
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Agrupar por">
            {GRANULARITIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={granularity === item.id}
                onClick={() => setGranularity(item.id)}
                className={segmentCls(granularity === item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      />
      {rows.every((row) => row.revenue === 0 && row.leads === 0) ? (
        <EmptyState>Nenhuma venda ou lead no período.</EmptyState>
      ) : (
        <BarChart
          ariaLabel="Receita atribuída aos parceiros por período"
          height={240}
          categories={chronological.map((row) => row.label)}
          series={[
            {
              key: 'revenue',
              label: 'Receita',
              tone: 'primary',
              values: chronological.map((row) => row.revenue),
              partialIndex: partialIndex ?? undefined
            }
          ]}
          yFormat={brlCompact}
          renderTooltip={(index) => {
            const row = chronological[index];
            const previous = chronological[index - 1];
            const delta = previous && previous.revenue > 0 ? changePct(row.revenue, previous.revenue) : null;
            return (
              <>
                <p className="mb-1 text-[12px] text-text-muted">
                  {row.startDate === row.endDate ? dayMonth(row.startDate) : `${dayMonth(row.startDate)} – ${dayMonth(row.endDate)}`}
                  {index === partialIndex ? ' · em andamento' : ''}
                </p>
                <TooltipRow tone="primary" label="Receita" value={brl(row.revenue)} />
                <TooltipRow label="Aquisições" value={num(row.acquisitions)} />
                <TooltipRow label="Leads" value={num(row.leads)} />
                <TooltipRow label="Conversão" value={row.leads > 0 ? pct((row.acquisitions / row.leads) * 100) : '—'} />
                {delta !== null && (
                  <p className={clsx('mt-1 text-[12px] tabular-nums', delta >= 0 ? 'text-ok' : 'text-danger')}>
                    {delta >= 0 ? '+' : '−'}
                    {pct(Math.abs(delta))} vs {granularity === 'day' ? 'dia' : granularity === 'week' ? 'semana' : 'mês'} anterior
                  </p>
                )}
              </>
            );
          }}
        />
      )}
    </Panel>
  );
};

// ─── Aba ──────────────────────────────────────────────────────────────────────

const PartnersTab = ({ period }: { period: Period }) => {
  const { partners, loading, error, leadsError, refetch } = usePartnerStats(period.startDate, period.endDate);
  const [type, setType] = useState<TypeFilter>('all');
  const [selected, setSelected] = useState<string | null>(null);

  const filtered = useMemo(() => (type === 'all' ? partners : partners.filter((item) => item.profileType === type)), [partners, type]);
  const visible = useMemo(() => filtered.filter((item) => item.revenue > 0 || item.leads > 0), [filtered]);
  const totals = useMemo(() => summarizePartners(filtered), [filtered]);
  const totalsAll = useMemo(() => summarizePartners(partners), [partners]);
  const byType = useMemo(
    () =>
      Object.fromEntries(
        PARTNER_PROFILE_TYPES.map((profileType) => [profileType, summarizePartners(partners.filter((item) => item.profileType === profileType))])
      ) as Record<PartnerProfileType, ReturnType<typeof summarizePartners>>,
    [partners]
  );

  // Começa sem seleção; some se o parceiro sair do filtro/período.
  useEffect(() => {
    if (selected && !visible.some((item) => item.id === selected)) setSelected(null);
  }, [visible, selected]);

  // Clicar fora da lista e do painel de compras deixa o painel em branco.
  const areaRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!selected) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (areaRef.current && target && !areaRef.current.contains(target)) setSelected(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [selected]);

  const selectedPartner = visible.find((item) => item.id === selected) ?? null;

  // Exporta as compras de todos os parceiros do filtro, não só do selecionado.
  useExportSheets(
    'partners.list',
    useMemo(
      (): ExportSheet[] | null =>
        loading || error
          ? null
          : [
              kpiSheet('KPIs parceiros', [
                { label: 'Receita atribuída', money: totals.revenue },
                { label: 'Parceiros com resultado', count: totals.active },
                { label: 'Leads recebidos', count: totals.leads },
                { label: 'Aquisições', count: totals.acquisitions },
                { label: 'Conversão', pct: totals.conversion },
                { label: 'Receita por lead', money: totals.leads > 0 ? totals.revenue / totals.leads : null },
                { label: 'Filtro', detail: type === 'all' ? 'Todos' : PARTNER_TYPE_LABELS[type].plural }
              ]),
              {
                name: 'Parceiros',
                columns: [
                  { label: 'Parceiro', width: 28 },
                  { label: 'Tipo', width: 16 },
                  { label: 'Receita', kind: 'money' },
                  { label: 'Leads', kind: 'int', width: 10 },
                  { label: 'Aquisições', kind: 'int', width: 12 },
                  { label: 'Conversão', kind: 'pct', width: 12 }
                ],
                rows: visible.map((item) => [item.name, PARTNER_TYPE_LABELS[item.profileType].label, item.revenue, item.leads, item.acquisitions, item.conversion])
              },
              {
                name: 'Compras por parceiro',
                columns: [
                  { label: 'Parceiro', width: 28 },
                  { label: 'Tipo', width: 16 },
                  { label: 'Data', kind: 'date', width: 12 },
                  { label: 'Pedido', width: 10 },
                  { label: 'Cliente', width: 28 },
                  { label: 'Telefone', width: 16 },
                  { label: 'Valor', kind: 'money' },
                  { label: 'Produtos', width: 60 }
                ],
                rows: visible.flatMap((item) =>
                  item.sales.map((sale) => [
                    item.name,
                    PARTNER_TYPE_LABELS[item.profileType].label,
                    (sale.saleDate ?? sale.soldAt ?? '').slice(0, 10),
                    sale.saleOrderId,
                    sale.clientName || 'Cliente sem nome',
                    formatPhoneBR(sale.clientPhone),
                    sale.saleAmount,
                    sale.products.map((product) => `${product.quantity}× ${product.productName}`).join(', ')
                  ])
                )
              }
            ],
      [loading, error, totals, visible, type]
    )
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonGrid count={5} className="grid-cols-2 lg:grid-cols-5" />
        <SkeletonBlock height={320} />
      </div>
    );
  }
  if (error) {
    return <ErrorState message={errorMessage(error, 'Falha ao carregar os parceiros.')} onRetry={refetch} />;
  }

  const filters: { id: TypeFilter; label: string; count: number; revenue: number }[] = [
    { id: 'all', label: 'Todos', count: partners.length, revenue: totalsAll.revenue },
    // Atletas e influenciadores sempre aparecem; os outros tipos, só quando há parceiro cadastrado.
    ...PARTNER_PROFILE_TYPES.filter((profileType) => profileType === 'athlete' || profileType === 'influencer' || byType[profileType].count > 0).map(
      (profileType) => ({
        id: profileType,
        label: PARTNER_TYPE_LABELS[profileType].plural,
        count: byType[profileType].count,
        revenue: byType[profileType].revenue
      })
    )
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Tipo de parceiro">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            role="radio"
            aria-checked={type === filter.id}
            onClick={() => setType(filter.id)}
            className={segmentCls(type === filter.id)}
          >
            {filter.label}
            <span className="ml-1.5 tabular-nums text-text-muted">{brlCompact(filter.revenue)}</span>
          </button>
        ))}
      </div>

      {leadsError && (
        <ErrorState message={`Leads indisponíveis: ${errorMessage(leadsError, 'falha ao carregar')}. Conversão sem base.`} onRetry={refetch} />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard
          label="Receita atribuída"
          info={INFO.partnerRevenue}
          value={brlCompact(totals.revenue)}
          helper={`${num(totals.active)} parceiros com resultado`}
          className="col-span-2 lg:col-span-1"
        />
        <KpiCard label="Leads recebidos" info={INFO.partnerLeads} value={num(totals.leads)} />
        <KpiCard label="Aquisições" info={INFO.acquisitions} value={num(totals.acquisitions)} />
        <KpiCard
          label="Conversão"
          info={INFO.conversion}
          value={pct(totals.conversion)}
          helper={totals.acquisitions > totals.leads && totals.leads > 0 ? 'Aquisições acima dos leads' : undefined}
        />
        <KpiCard label="Receita por lead" info={INFO.revenuePerLead} value={totals.leads > 0 ? brlCompact(totals.revenue / totals.leads) : '—'} />
      </div>

      <div ref={areaRef} className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Panel>
          <PanelHeader title="Parceiros" subtitle={`${periodLabel(period)} · clique para ver quem comprou`} />
          <HBarList
            items={visible.map((partner) => ({
              key: partner.id,
              label: partner.name,
              value: partner.revenue,
              valueLabel: brlCompact(partner.revenue),
              tone: partner.profileType === 'athlete' ? 'primary' : 'warn',
              detail: `${PARTNER_TYPE_LABELS[partner.profileType].label} · ${plural(partner.leads, 'lead', 'leads')} · ${plural(partner.acquisitions, 'aquisição', 'aquisições')} · ${pct(partner.conversion)}`
            }))}
            selectedKey={selected}
            onSelect={(key) => setSelected((current) => (current === key ? null : key))}
            emptyLabel="Nenhum parceiro com leads ou vendas no período."
          />
        </Panel>
        {selectedPartner ? (
          <Buyers key={selectedPartner.id} partner={selectedPartner} period={period} />
        ) : (
          <Panel className="flex items-center justify-center">
            <EmptyState>
              {visible.length ? 'Selecione um parceiro para ver quem comprou com ele.' : 'Nenhum parceiro com resultado no período.'}
            </EmptyState>
          </Panel>
        )}
        <div className="lg:col-span-2">
          <PartnerResultsPanel
            period={period}
            type={type}
            selected={selected}
            onSelect={(id) => setSelected((current) => (current === id ? null : id))}
          />
        </div>
        <div className="lg:col-span-2">
          <PeriodBreakdown partners={filtered} partner={selectedPartner} period={period} />
        </div>
      </div>
    </div>
  );
};

export default PartnersTab;
