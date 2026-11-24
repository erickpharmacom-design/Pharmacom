import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileSpreadsheet, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { DateField } from '@/components/ui/DateRangePicker';
import { useAccess } from '@/hooks/useAccess';
import { GLASS_DIVIDER } from '@/styles/glass';
import {
  getCrmHistory,
  getCrmOverview,
  getCrmTransitions,
  recomputeSegments,
  type ClientFilters,
  type HistoryPoint,
  type Segment,
  type SegmentMetrics,
  type SegmentOrNone
} from '@/services/crm.service';
import { downloadSheets, type ExportSheet } from '../dashboard/bi/excelExport';
import { brl, brlCompact, num, pct } from '../dashboard/bi/format';
import { ErrorState, Panel, PanelHeader, SkeletonBlock, segmentCls } from '../dashboard/bi/ui';
import { brDate, SEGMENT_INFO, SEGMENT_ORDER } from './crm';
import { Notice, SegmentBadge } from './CrmUi';

const localToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const daysAgo = (days: number) => {
  const date = new Date(`${localToday()}T12:00:00`);
  date.setDate(date.getDate() - days);
  return date.toISOString().slice(0, 10);
};
const monthStart = (offset = 0) => {
  const today = new Date(`${localToday()}T12:00:00`);
  return new Date(today.getFullYear(), today.getMonth() + offset, 1, 12).toISOString().slice(0, 10);
};
const monthEnd = (offset = 0) => {
  const today = new Date(`${localToday()}T12:00:00`);
  return new Date(today.getFullYear(), today.getMonth() + offset + 1, 0, 12).toISOString().slice(0, 10);
};

type PeriodPreset = 'all' | 'month' | 'last_month' | '90d' | 'custom';
const PERIODS: { id: PeriodPreset; label: string }[] = [
  { id: 'all', label: 'Todo o histórico' },
  { id: 'month', label: 'Este mês' },
  { id: 'last_month', label: 'Mês anterior' },
  { id: '90d', label: '90 dias' },
  { id: 'custom', label: 'Período' }
];

const rangeFor = (preset: PeriodPreset, custom: { start: string; end: string }) => {
  if (preset === 'month') return { start: monthStart(), end: localToday() };
  if (preset === 'last_month') return { start: monthStart(-1), end: monthEnd(-1) };
  if (preset === '90d') return { start: daysAgo(89), end: localToday() };
  if (preset === 'custom') return custom;
  return { start: null, end: null };
};

const money = (value: number | null) => (value === null ? '—' : brl(value));
const percent = (value: number | null) => (value === null ? '—' : pct(value));

const SEGMENT_COLUMNS = [
  { label: 'Segmento', width: 14 },
  { label: 'Clientes', kind: 'int' as const, width: 10 },
  { label: '% clientes', kind: 'pct' as const, width: 11 },
  { label: 'Compraram no período', kind: 'int' as const, width: 12 },
  { label: 'Faturamento', kind: 'money' as const },
  { label: '% faturamento', kind: 'pct' as const, width: 13 },
  { label: 'Lucro', kind: 'money' as const },
  { label: 'Margem', kind: 'pct' as const, width: 10 },
  { label: 'Pedidos', kind: 'int' as const, width: 10 },
  { label: '% pedidos', kind: 'pct' as const, width: 11 },
  { label: 'Ticket médio', kind: 'money' as const },
  { label: 'Qtd. produtos', kind: 'number' as const, width: 12 },
  { label: 'Produtos únicos', kind: 'int' as const, width: 12 },
  { label: 'Preço médio', kind: 'money' as const }
];

const segmentRow = (row: SegmentMetrics, label: string) => [
  label,
  row.clients,
  row.shareClientsPct,
  row.buyers,
  row.revenue,
  row.shareRevenuePct,
  row.profit,
  row.marginPct,
  row.orders,
  row.shareOrdersPct,
  row.avgTicket,
  row.units,
  row.distinctProducts,
  row.avgPrice
];

// ─── Histórico ────────────────────────────────────────────────────────────────

const SEGMENTS: Segment[] = ['gold', 'silver', 'bronze'];

const groupHistory = (points: HistoryPoint[]) => {
  const byDate = new Map<string, Record<Segment, HistoryPoint | undefined>>();
  for (const point of points) {
    const entry = byDate.get(point.referenceDate) ?? { gold: undefined, silver: undefined, bronze: undefined };
    entry[point.segment] = point;
    byDate.set(point.referenceDate, entry);
  }
  return [...byDate.entries()].map(([date, entry]) => {
    const total = SEGMENTS.reduce((sum, segment) => sum + (entry[segment]?.clients ?? 0), 0);
    const sum = (key: 'up' | 'down' | 'new') => SEGMENTS.reduce((acc, segment) => acc + (entry[segment]?.[key] ?? 0), 0);
    return { date, entry, total, up: sum('up'), down: sum('down'), entered: sum('new') };
  });
};

const HistoryPanel = ({ dates }: { dates: string[] }) => {
  const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('week');
  const [months, setMonths] = useState(3);
  const end = dates[0] ?? localToday();
  const start = daysAgo(months * 31);
  const query = useQuery({
    queryKey: ['crm', 'history', start, end, granularity],
    queryFn: () => getCrmHistory(start, end, granularity),
    enabled: dates.length > 0,
    staleTime: 60_000
  });
  const rows = useMemo(() => groupHistory(query.data ?? []).reverse(), [query.data]);

  return (
    <Panel>
      <PanelHeader
        title="Evolução dos segmentos"
        subtitle="Tamanho de cada segmento em cada data e quem subiu, desceu ou entrou desde a classificação anterior."
        action={
          <div className="flex flex-wrap items-center gap-1">
            {(['day', 'week', 'month'] as const).map((item) => (
              <button key={item} type="button" onClick={() => setGranularity(item)} className={segmentCls(granularity === item)}>
                {item === 'day' ? 'Diário' : item === 'week' ? 'Semanal' : 'Mensal'}
              </button>
            ))}
            <Select value={String(months)} onChange={(event) => setMonths(Number(event.target.value))} className="h-8 w-[130px] text-[13px]">
              <option value="1">Último mês</option>
              <option value="3">3 meses</option>
              <option value="6">6 meses</option>
              <option value="12">12 meses</option>
            </Select>
          </div>
        }
      />
      {query.isPending && dates.length > 0 ? (
        <SkeletonBlock height={200} />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-text-muted">Ainda não há histórico. A classificação roda todo dia às 5h15.</p>
      ) : (
        <div className="max-h-[420px] overflow-auto [scrollbar-width:thin]">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                <th className="px-2 py-2 font-medium">Data</th>
                <th className="w-[45%] px-2 py-2 font-medium">Composição</th>
                <th className="px-2 py-2 text-right font-medium">Clientes</th>
                <th className="px-2 py-2 text-right font-medium">Subiram</th>
                <th className="px-2 py-2 text-right font-medium">Desceram</th>
                <th className="px-2 py-2 text-right font-medium">Novos</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((row) => (
                <tr key={row.date} className={clsx('border-b last:border-b-0', GLASS_DIVIDER)}>
                  <td className="whitespace-nowrap px-2 py-2 text-text-secondary">{brDate(row.date)}</td>
                  <td className="px-2 py-2">
                    <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/[0.04]" aria-label="Composição dos segmentos">
                      {SEGMENTS.map((segment) => {
                        const clients = row.entry[segment]?.clients ?? 0;
                        return (
                          <span
                            key={segment}
                            className={SEGMENT_INFO[segment].dot}
                            style={{ width: `${row.total > 0 ? (clients / row.total) * 100 : 0}%` }}
                            title={`${SEGMENT_INFO[segment].label}: ${num(clients)}`}
                          />
                        );
                      })}
                    </div>
                    <span className="mt-0.5 block text-[11.5px] text-text-muted">
                      {SEGMENTS.map((segment) => `${SEGMENT_INFO[segment].label} ${num(row.entry[segment]?.clients ?? 0)}`).join(' · ')}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right text-text-primary">{num(row.total)}</td>
                  <td className="px-2 py-2 text-right text-ok">{num(row.up)}</td>
                  <td className="px-2 py-2 text-right text-danger">{num(row.down)}</td>
                  <td className="px-2 py-2 text-right text-primary">{num(row.entered)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};

// ─── Matriz ───────────────────────────────────────────────────────────────────

const GROUP_LABEL = { up: 'Promovidos', down: 'Rebaixados', kept: 'Mantidos', new: 'Novos' } as const;
const GROUP_TONE = { up: 'text-ok', down: 'text-danger', kept: 'text-text-primary', new: 'text-primary' } as const;

const TransitionPanel = ({ dates }: { dates: string[] }) => {
  const [toDate, setToDate] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState<string | null>(null);
  const to = toDate ?? dates[0] ?? null;
  // Padrão: o snapshot de uns 30 dias antes (ou o mais antigo que houver).
  const from = fromDate ?? dates.find((date) => to !== null && date <= daysAgo(30)) ?? dates[dates.length - 1] ?? null;
  const valid = Boolean(from && to && from < to);
  const query = useQuery({
    queryKey: ['crm', 'transitions', from, to],
    queryFn: () => getCrmTransitions(from!, to!),
    enabled: valid,
    staleTime: 60_000
  });
  const matrix = query.data;
  const cell = (fromSegment: SegmentOrNone, toSegment: SegmentOrNone) =>
    matrix?.cells.find((item) => item.from === fromSegment && item.to === toSegment)?.clients ?? 0;

  return (
    <Panel>
      <PanelHeader
        title="Matriz de movimentação"
        subtitle="De onde cada cliente veio e para onde foi entre duas classificações. Faturamento e lucro: pedidos pagos entre as duas datas."
        action={
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-text-secondary">
            De
            <Select value={from ?? ''} onChange={(event) => setFromDate(event.target.value)} className="h-8 w-[130px] text-[13px]">
              {dates.map((date) => (
                <option key={date} value={date}>
                  {brDate(date)}
                </option>
              ))}
            </Select>
            até
            <Select value={to ?? ''} onChange={(event) => setToDate(event.target.value)} className="h-8 w-[130px] text-[13px]">
              {dates.map((date) => (
                <option key={date} value={date}>
                  {brDate(date)}
                </option>
              ))}
            </Select>
          </div>
        }
      />
      {!valid ? (
        <p className="py-6 text-center text-[13px] text-text-muted">
          {dates.length < 2 ? 'A matriz aparece quando houver duas classificações (a partir de amanhã).' : 'Escolha uma data inicial anterior à final.'}
        </p>
      ) : query.isPending ? (
        <SkeletonBlock height={220} />
      ) : query.error || !matrix ? (
        <ErrorState message={query.error instanceof Error ? query.error.message : 'Falha ao carregar a matriz.'} onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {matrix.groups.map((group) => (
              <div key={group.group} className="rounded-xl bg-background/60 px-3 py-2.5">
                <span className="block text-[12px] text-text-muted">{GROUP_LABEL[group.group]}</span>
                <span className={clsx('block text-[18px] font-semibold tabular-nums', GROUP_TONE[group.group])}>{num(group.clients)}</span>
                <span className="block text-[12px] tabular-nums text-text-secondary">
                  {brlCompact(group.revenue)} · lucro {brlCompact(group.profit)}
                </span>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-center text-[13px] tabular-nums">
              <thead>
                <tr className="text-[12px] text-text-muted">
                  <th className="px-2 py-1.5 text-left font-medium">
                    {brDate(from)} ↓ · {brDate(to)} →
                  </th>
                  {SEGMENT_ORDER.map((segment) => (
                    <th key={segment} className="px-2 py-1.5 font-medium">
                      {SEGMENT_INFO[segment].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SEGMENT_ORDER.map((fromSegment) => (
                  <tr key={fromSegment}>
                    <td className="px-2 py-1.5 text-left">
                      <SegmentBadge segment={fromSegment} />
                    </td>
                    {SEGMENT_ORDER.map((toSegment) => {
                      const clients = cell(fromSegment, toSegment);
                      const kind = fromSegment === toSegment ? 'kept' : SEGMENT_ORDER.indexOf(toSegment) < SEGMENT_ORDER.indexOf(fromSegment) ? 'up' : 'down';
                      return (
                        <td key={toSegment} className="px-1 py-1">
                          <span
                            className={clsx(
                              'block rounded-lg px-2 py-1.5',
                              clients === 0 ? 'text-text-muted' : kind === 'kept' ? 'bg-white/[0.06] text-text-primary' : kind === 'up' ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger'
                            )}
                          >
                            {num(clients)}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
};

// ─── Aba ──────────────────────────────────────────────────────────────────────

const CrmOverviewTab = ({ onOpenClients }: { onOpenClients: (filters: ClientFilters) => void }) => {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const [referenceDate, setReferenceDate] = useState<string | null>(null);
  const [preset, setPreset] = useState<PeriodPreset>('all');
  const [custom, setCustom] = useState({ start: monthStart(), end: localToday() });
  const range = rangeFor(preset, custom);

  const query = useQuery({
    queryKey: ['crm', 'overview', referenceDate, range.start, range.end],
    queryFn: () => getCrmOverview({ referenceDate, startDate: range.start, endDate: range.end }),
    staleTime: 60_000
  });
  const data = query.data;

  const recompute = useMutation({
    mutationFn: () => recomputeSegments(null),
    onSuccess: (run) => {
      toast.success('Segmentação recalculada', {
        description: `${num(run.clients)} clientes: ${num(run.gold)} Ouro, ${num(run.silver)} Prata, ${num(run.bronze)} Bronze.`
      });
      void queryClient.invalidateQueries({ queryKey: ['crm'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Falha ao recalcular.')
  });

  const exportPanel = async () => {
    if (!data) return;
    const sheets: ExportSheet[] = [
      {
        name: 'Segmentos',
        columns: SEGMENT_COLUMNS,
        rows: [...data.segments.map((row) => segmentRow(row, SEGMENT_INFO[row.segment].label)), segmentRow(data.totals, 'Total')]
      },
      {
        name: 'Regra',
        columns: [{ label: 'Item', width: 30 }, { label: 'Valor', width: 70 }],
        rows: [
          ['Classificação de', brDate(data.referenceDate)],
          ['Período dos pedidos', data.period.startDate ? `${brDate(data.period.startDate)} a ${brDate(data.period.endDate)}` : `Todo o histórico até ${brDate(data.period.endDate)}`],
          ['Score', '0,5 × percentil do faturamento + 0,5 × percentil dos pedidos (PERCENT_RANK sobre a base com compra)'],
          ['Tercis', 'Ouro até CEIL(N/3), Prata até CEIL(2N/3), resto Bronze; desempate por faturamento, pedidos e cliente'],
          ['Conferência', `Vendas pagas no período: ${brl(data.reconciliation.revenue)} em ${num(data.reconciliation.orders)} pedidos${data.reconciliation.matches ? ' (bate com a soma dos segmentos)' : ' (NÃO bate)'}`]
        ]
      }
    ];
    try {
      await downloadSheets(`crm-segmentos-${data.referenceDate ?? 'atual'}.xlsx`, sheets);
    } catch {
      toast.error('Não foi possível gerar a planilha.');
    }
  };

  if (query.isPending) return <SkeletonBlock height={420} />;
  if (query.error || !data) {
    return <ErrorState message={query.error instanceof Error ? query.error.message : 'Falha ao carregar a segmentação.'} onRetry={() => void query.refetch()} />;
  }

  const periodText = data.period.startDate ? `pedidos de ${brDate(data.period.startDate)} a ${brDate(data.period.endDate)}` : `todos os pedidos até ${brDate(data.period.endDate)}`;
  const isCurrent = !referenceDate || referenceDate === data.snapshotDates[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0">
            <span className="mb-1 block text-[12px] text-text-muted">Classificação de</span>
            <Select value={referenceDate ?? ''} onChange={(event) => setReferenceDate(event.target.value || null)} className="h-9 w-[170px] text-[13px]">
              <option value="">Atual{data.snapshotDates[0] ? ` (${brDate(data.snapshotDates[0])})` : ''}</option>
              {data.snapshotDates.slice(1).map((date) => (
                <option key={date} value={date}>
                  {brDate(date)}
                </option>
              ))}
            </Select>
          </label>
          <div className="min-w-0">
            <span className="mb-1 block text-[12px] text-text-muted">Métricas dos pedidos</span>
            <div className="flex flex-wrap items-center gap-1">
              {PERIODS.map((item) => (
                <button key={item.id} type="button" onClick={() => setPreset(item.id)} className={segmentCls(preset === item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {preset === 'custom' && (
            <div className="flex items-center gap-2">
              <DateField value={custom.start} onChange={(start) => setCustom((value) => ({ ...value, start }))} max={custom.end} />
              <DateField value={custom.end} onChange={(end) => setCustom((value) => ({ ...value, end }))} min={custom.start} max={localToday()} />
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => void exportPanel()}>
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            Excel
          </Button>
          {can('crm', 'edit') && (
            <Button size="sm" onClick={() => recompute.mutate()} disabled={recompute.isPending} title="Recalcula a classificação de hoje (substitui a de hoje, não duplica)">
              <RefreshCw className={clsx('h-4 w-4', recompute.isPending && 'animate-spin')} aria-hidden="true" />
              {recompute.isPending ? 'Calculando…' : 'Recalcular hoje'}
            </Button>
          )}
        </div>
      </div>

      {!data.referenceDate ? (
        <Notice tone="warn">Ainda não há classificação calculada. Use “Recalcular hoje” ou espere a rotina diária das 5h15.</Notice>
      ) : (
        <p className="text-[13px] text-text-secondary">
          Segmento de cada cliente <strong className="font-medium text-text-primary">na classificação de {brDate(data.referenceDate)}</strong>
          {isCurrent ? ' (atual)' : ''} · métricas: {periodText}.
          {data.lastRun && ` Última execução: ${new Date(data.lastRun.createdAt).toLocaleString('pt-BR')} (${data.lastRun.trigger === 'schedule' ? 'automática' : `manual${data.lastRun.triggeredByEmail ? `, ${data.lastRun.triggeredByEmail}` : ''}`}).`}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {data.segments.map((row) => (
          <button
            key={row.segment}
            type="button"
            onClick={() => onOpenClients({ segments: [row.segment], reference_date: referenceDate })}
            className="flex min-w-0 flex-col rounded-xl border border-white/[0.06] bg-white/[0.025] px-4 py-3.5 text-left transition-colors hover:border-white/[0.12] hover:bg-white/[0.04]"
            title="Ver os clientes deste segmento"
          >
            <SegmentBadge segment={row.segment} className="self-start" />
            <span className="mt-2 text-[22px] font-semibold tabular-nums text-text-primary">
              {num(row.clients)}
              <span className="ml-1.5 text-[13px] font-normal text-text-muted">{percent(row.shareClientsPct)}</span>
            </span>
            <span className="text-[12.5px] tabular-nums text-text-secondary">
              {brlCompact(row.revenue)} ({percent(row.shareRevenuePct)} do faturamento)
            </span>
            <span className="text-[12.5px] tabular-nums text-text-muted">
              ticket {money(row.avgTicket)} · margem {percent(row.marginPct)}
            </span>
          </button>
        ))}
      </div>

      <Panel>
        <PanelHeader
          title="Indicadores por segmento"
          subtitle={`Margem = lucro ÷ faturamento · ticket = faturamento ÷ pedidos · preço médio = faturamento ÷ quantidade de produtos.`}
          action={
            <span className={clsx('rounded-full px-2.5 py-1 text-[12px]', data.reconciliation.matches ? 'bg-ok/10 text-ok' : 'bg-warn/10 text-warn')}>
              {data.reconciliation.matches ? '✓ Confere' : '⚠ Não confere'} com as vendas pagas: {brl(data.reconciliation.revenue)} · {num(data.reconciliation.orders)} pedidos
            </span>
          }
        />
        <div className="overflow-x-auto [scrollbar-width:thin]">
          <table className="w-full min-w-[980px] text-right text-[13px] tabular-nums">
            <thead>
              <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                <th className="px-2 py-2 text-left font-medium">Segmento</th>
                <th className="px-2 py-2 font-medium">Clientes</th>
                <th className="px-2 py-2 font-medium" title="Clientes do segmento que compraram no período">Compraram</th>
                <th className="px-2 py-2 font-medium">Faturamento</th>
                <th className="px-2 py-2 font-medium">Share fat.</th>
                <th className="px-2 py-2 font-medium">Lucro</th>
                <th className="px-2 py-2 font-medium">Margem</th>
                <th className="px-2 py-2 font-medium">Pedidos</th>
                <th className="px-2 py-2 font-medium">Share ped.</th>
                <th className="px-2 py-2 font-medium">Ticket médio</th>
                <th className="px-2 py-2 font-medium">Qtd. produtos</th>
                <th className="px-2 py-2 font-medium">Produtos únicos</th>
                <th className="px-2 py-2 font-medium">Preço médio</th>
              </tr>
            </thead>
            <tbody>
              {[...data.segments, data.totals].map((row, index) => {
                const isTotal = index === data.segments.length;
                return (
                  <tr key={isTotal ? 'total' : row.segment} className={clsx('border-b last:border-b-0', GLASS_DIVIDER, isTotal && 'font-semibold')}>
                    <td className="px-2 py-2 text-left">{isTotal ? <span className="text-text-primary">Total</span> : <SegmentBadge segment={row.segment} />}</td>
                    <td className="px-2 py-2 text-text-primary">{num(row.clients)}</td>
                    <td className="px-2 py-2 text-text-secondary">{num(row.buyers)}</td>
                    <td className="px-2 py-2 text-text-primary">{brl(row.revenue)}</td>
                    <td className="px-2 py-2 text-text-secondary">{percent(row.shareRevenuePct)}</td>
                    <td className="px-2 py-2 text-text-primary">{brl(row.profit)}</td>
                    <td className="px-2 py-2 text-text-secondary">{percent(row.marginPct)}</td>
                    <td className="px-2 py-2 text-text-primary">{num(row.orders)}</td>
                    <td className="px-2 py-2 text-text-secondary">{percent(row.shareOrdersPct)}</td>
                    <td className="px-2 py-2 text-text-primary">{money(row.avgTicket)}</td>
                    <td className="px-2 py-2 text-text-secondary">{num(row.units)}</td>
                    <td className="px-2 py-2 text-text-secondary">{num(row.distinctProducts)}</td>
                    <td className="px-2 py-2 text-text-primary">{money(row.avgPrice)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[12px] text-text-muted">
          Produtos únicos do total não é a soma dos segmentos (o mesmo produto aparece em vários). “Sem compra” = clientes sem pedido pago até a data da
          classificação; ficam fora dos tercis.
        </p>
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <HistoryPanel dates={data.snapshotDates} />
        <TransitionPanel dates={data.snapshotDates} />
      </div>
    </div>
  );
};

export default CrmOverviewTab;
