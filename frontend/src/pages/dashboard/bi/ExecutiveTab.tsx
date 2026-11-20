import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, CheckCheck, ChevronRight, History, Pencil, X } from 'lucide-react';
import AlertHistoryList from '@/components/ui/AlertHistoryList';
import type { CrmMonthlyPoint, SalesScoreboardData } from '@/services/orders.service';
import { errorMessage, useCrmIndicators, useSalesScoreboard, useSellersReport } from '../dashboardQueries';
import { brl, brlCompact, capitalize, changePct, monthName, num, pct, share } from './format';
import { lastMonthsRange, previousMonthToDate } from './period';
import { Legend, LineChart, TooltipRow, HBarList, splitPartial } from './charts';
import { Chip, DeltaChip, ErrorState, KpiCard, Panel, PanelHeader, ProgressBar, SkeletonBlock, SkeletonGrid, segmentCls } from './ui';
import type { DashboardTab } from './tabs';
import { summarizePartners, usePartnerStats } from './usePartnerStats';
import { useAlertReads, useAttentionAlerts } from './alerts';
import { INFO } from './glossary';
import MonthlyGoalDialog from './MonthlyGoalDialog';
import { kpiSheet, monthCell, useExportSheets } from './excelExport';
import { useAccess } from '@/hooks/useAccess';

// ─── Indicadores do mês ───────────────────────────────────────────────────────

const ExecutiveKpis = ({
  board,
  monthPoint,
  previousToDate,
  previousToDateLabel
}: {
  board: SalesScoreboardData;
  monthPoint: CrmMonthlyPoint | null;
  previousToDate: { net_revenue: number; gross_margin_pct: number | null; avg_ticket: number } | null;
  previousToDateLabel: string;
}) => {
  const goal = board.monthly_goal.revenue_goal;
  const goalPct = goal > 0 ? board.monthly_goal.progress_revenue_pct ?? share(board.current_month.revenue, goal) : null;
  const remaining = goal > 0 ? Math.max(board.monthly_goal.gap_to_goal, 0) : null;
  const beaten = board.monthly_goal.goal_beaten;
  const [goalDialogOpen, setGoalDialogOpen] = useState(false);
  const canEditGoal = useAccess().can('goals', 'edit');
  const vsLabel = `vs ${previousToDateLabel}`;
  const marginDelta =
    monthPoint?.gross_margin_pct != null && previousToDate?.gross_margin_pct != null
      ? monthPoint.gross_margin_pct - previousToDate.gross_margin_pct
      : null;
  // Primitivos: o objeto do período anterior é recriado a cada render da aba.
  const previousTicket = previousToDate?.avg_ticket;
  const previousNet = previousToDate?.net_revenue;
  useExportSheets(
    'executive.kpis',
    useMemo(
      () => [
        kpiSheet('KPIs do mês', [
          { label: 'Faturamento', money: board.current_month.revenue, detail: `Até o dia ${board.reference.day_of_month}` },
          { label: `Faturamento ${vsLabel}`, pct: board.comparison.same_day_revenue_change_pct },
          { label: 'Meta do mês', money: goal > 0 ? goal : null, detail: goal > 0 ? (beaten ? 'Meta batida' : undefined) : 'Nenhuma meta cadastrada para o mês' },
          { label: 'Meta atingida', pct: goalPct },
          { label: 'Falta para a meta', money: remaining },
          { label: 'Margem bruta', pct: monthPoint?.gross_margin_pct ?? null },
          { label: `Margem bruta ${vsLabel} (pp)`, count: marginDelta },
          { label: 'Pedidos pagos', count: board.current_month.orders },
          { label: `Pedidos pagos ${vsLabel}`, pct: board.comparison.same_day_orders_change_pct },
          { label: 'Ticket médio', money: board.current_month.avg_ticket },
          { label: `Ticket médio ${vsLabel}`, pct: changePct(board.current_month.avg_ticket, previousTicket) },
          { label: 'Receita líquida', money: monthPoint?.net_revenue ?? null },
          { label: `Receita líquida ${vsLabel}`, pct: monthPoint ? changePct(monthPoint.net_revenue, previousNet) : null },
          { label: 'Projeção do mês', money: board.projection.run_rate_revenue, detail: 'No ritmo atual de vendas' },
          { label: 'Clientes novos', count: board.current_month.new_clients },
          { label: 'Clientes que compraram no mês', count: board.current_month.unique_clients }
        ])
      ],
      [board, monthPoint, previousTicket, previousNet, vsLabel, goal, goalPct, remaining, beaten, marginDelta]
    )
  );

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        label="Faturamento"
        info={INFO.revenueMonth(board.reference.day_of_month, monthName(board.reference.current_month, true))}
        value={brlCompact(board.current_month.revenue)}
        delta={<DeltaChip value={board.comparison.same_day_revenue_change_pct} label={vsLabel} />}
      />
      <KpiCard
        label="Meta do mês"
        info={INFO.goal}
        value={goalPct === null ? 'Sem meta' : pct(goalPct)}
        tone={beaten ? 'good' : 'default'}
        action={
          canEditGoal ? (
            <button
              type="button"
              onClick={() => setGoalDialogOpen(true)}
              aria-label={goal > 0 ? 'Alterar meta do mês' : 'Definir meta do mês'}
              className="-my-1 -mr-1.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[12px] text-text-muted transition-colors hover:bg-white/[0.06] hover:text-text-primary"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              <span className="hidden sm:inline">{goal > 0 ? 'Alterar' : 'Definir'}</span>
            </button>
          ) : undefined
        }
        helper={
          goal > 0
            ? beaten
              ? `Meta de ${brlCompact(goal)} batida`
              : `${brl(remaining ?? 0)} restantes de ${brlCompact(goal)}`
            : 'Nenhuma meta cadastrada para o mês'
        }
      >
        {goalPct !== null && <ProgressBar value={goalPct} tone={beaten ? 'ok' : 'primary'} />}
        <MonthlyGoalDialog open={goalDialogOpen} onClose={() => setGoalDialogOpen(false)} />
      </KpiCard>
      <KpiCard
        label="Margem bruta"
        info={INFO.grossMargin}
        value={pct(monthPoint?.gross_margin_pct ?? null)}
        delta={<DeltaChip value={marginDelta} unit="pp" label={vsLabel} />}
      />
      <KpiCard
        label="Pedidos pagos"
        info={INFO.paidOrders}
        value={num(board.current_month.orders)}
        delta={<DeltaChip value={board.comparison.same_day_orders_change_pct} label={vsLabel} />}
      />
      <KpiCard
        label="Ticket médio"
        info={INFO.avgTicket}
        value={brl(board.current_month.avg_ticket)}
        delta={<DeltaChip value={changePct(board.current_month.avg_ticket, previousToDate?.avg_ticket)} label={vsLabel} />}
      />
      <KpiCard
        label="Receita líquida"
        info={INFO.netRevenue}
        value={monthPoint ? brlCompact(monthPoint.net_revenue) : '—'}
        delta={<DeltaChip value={monthPoint ? changePct(monthPoint.net_revenue, previousToDate?.net_revenue) : null} label={vsLabel} />}
      />
      <KpiCard
        label="Projeção do mês"
        info={INFO.projection}
        value={brlCompact(board.projection.run_rate_revenue)}
        tone="projected"
        helper={
          goal > 0
            ? board.projection.run_rate_revenue >= goal
              ? 'Nesse ritmo, a meta é batida'
              : `Abaixo da meta em ${brlCompact(goal - board.projection.run_rate_revenue)}`
            : 'No ritmo atual de vendas'
        }
      />
      <KpiCard
        label="Clientes novos"
        info={INFO.newClients}
        value={num(board.current_month.new_clients)}
        helper={`${num(board.current_month.unique_clients)} clientes compraram no mês`}
      />
    </div>
  );
};

// ─── Gráfico principal ────────────────────────────────────────────────────────

type ChartMode = 'daily' | 'monthly';

const SalesEvolution = ({ board, months }: { board: SalesScoreboardData; months: CrmMonthlyPoint[] }) => {
  const [mode, setMode] = useState<ChartMode>('daily');
  const goal = board.monthly_goal.revenue_goal;
  const currentLabel = capitalize(monthName(board.reference.current_month, true));
  const previousLabel = capitalize(monthName(board.reference.previous_month, true));

  const daily = useMemo(() => {
    const totalDays = Math.max(board.reference.days_in_month, board.daily_series.previous.length, 1);
    const today = board.reference.day_of_month;
    const current = Array.from({ length: totalDays }, (_, index) => {
      const point = board.daily_series.current.find((item) => item.day === index + 1);
      return index + 1 <= today ? point?.cumulative_revenue ?? null : null;
    });
    // Preenche dias sem venda com o acumulado anterior (a linha não "cai" nem some).
    let carry = 0;
    for (let index = 0; index < today && index < totalDays; index += 1) {
      if (current[index] === null) current[index] = carry;
      carry = current[index] ?? carry;
    }
    const previous = Array.from({ length: totalDays }, (_, index) => {
      const point = board.daily_series.previous.find((item) => item.day === index + 1);
      return point ? point.cumulative_revenue : null;
    });
    // Projeção: do acumulado de hoje até a estimativa de fechamento, em linha reta (ritmo médio).
    const projection = Array.from({ length: totalDays }, (_, index) => {
      if (index + 1 < today) return null;
      const daysLeft = totalDays - today;
      if (daysLeft <= 0) return null;
      const progress = (index + 1 - today) / daysLeft;
      return carry + (board.projection.run_rate_revenue - carry) * progress;
    });
    return { totalDays, today, current, previous, projection };
  }, [board]);

  const monthly = useMemo(() => {
    const labels = months.map((point) => capitalize(monthName(point.month)));
    const lastIndex = months.length - 1;
    const realized = months.map((point) => point.revenue);
    const projected = months.map((_, index) =>
      index === lastIndex ? board.projection.run_rate_revenue : index === lastIndex - 1 ? months[index].revenue : null
    );
    return { labels, realized, projected, lastIndex };
  }, [months, board]);

  // Exporta as duas visões do gráfico, qualquer que seja a aberta.
  useExportSheets(
    'executive.evolution',
    useMemo(
      () => [
        {
          name: 'Acumulado diário',
          columns: [
            { label: 'Dia', kind: 'int' as const, width: 8 },
            { label: `${currentLabel} (acumulado)`, kind: 'money' as const, width: 20 },
            { label: `${previousLabel} (acumulado)`, kind: 'money' as const, width: 20 },
            { label: 'Projeção', kind: 'money' as const }
          ],
          rows: daily.current.map((value, index) => [index + 1, value, daily.previous[index], daily.current[index] === null ? daily.projection[index] : null])
        },
        {
          name: 'Faturamento mensal',
          columns: [
            { label: 'Mês', width: 12 },
            { label: 'Faturamento', kind: 'money' as const },
            { label: 'Pedidos', kind: 'int' as const, width: 10 },
            { label: 'Ticket médio', kind: 'money' as const },
            { label: 'Receita líquida', kind: 'money' as const },
            { label: 'Margem bruta', kind: 'pct' as const, width: 12 },
            { label: 'vs mês anterior', kind: 'pct' as const, width: 14 },
            { label: 'Projeção de fechamento', kind: 'money' as const, width: 20 },
            { label: 'Situação', width: 14 }
          ],
          rows: months.map((point, index) => {
            const isCurrent = index === months.length - 1;
            return [
              monthCell(point.month),
              point.revenue,
              point.orders,
              point.avg_ticket,
              point.net_revenue,
              point.gross_margin_pct,
              isCurrent ? null : point.growth_pct,
              isCurrent ? board.projection.run_rate_revenue : null,
              isCurrent ? 'Em andamento' : 'Fechado'
            ];
          })
        }
      ],
      [daily, months, board, currentLabel, previousLabel]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Evolução das vendas"
        subtitle={
          mode === 'daily'
            ? `Acumulado de ${currentLabel.toLowerCase()} vs ${previousLabel.toLowerCase()}, dia a dia`
            : 'Faturamento pago por mês · o mês atual ainda está em andamento'
        }
        action={
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Visualização do gráfico">
            <button type="button" role="radio" aria-checked={mode === 'daily'} onClick={() => setMode('daily')} className={segmentCls(mode === 'daily')}>
              Mês atual
            </button>
            <button type="button" role="radio" aria-checked={mode === 'monthly'} onClick={() => setMode('monthly')} className={segmentCls(mode === 'monthly')}>
              Mensal
            </button>
          </div>
        }
      />

      {mode === 'daily' ? (
        <>
          <Legend
            items={[
              { label: `${currentLabel} (realizado)`, tone: 'primary' },
              { label: `${previousLabel}`, tone: 'muted', style: 'dashed' },
              { label: 'Projeção', tone: 'primary', style: 'dotted' },
              ...(goal > 0 ? [{ label: 'Meta', tone: 'warn' as const, style: 'dotted' as const }] : [])
            ]}
          />
          <div className="mt-3">
            <LineChart
              ariaLabel="Faturamento acumulado do mês atual comparado ao mês anterior"
              xLabels={Array.from({ length: daily.totalDays }, (_, index) => String(index + 1))}
              xTickEvery={5}
              series={[
                { key: 'previous', label: previousLabel, tone: 'muted', values: daily.previous, style: 'dashed' },
                { key: 'projection', label: 'Projeção', tone: 'primary', values: daily.projection, style: 'dotted' },
                { key: 'current', label: currentLabel, tone: 'primary', values: daily.current, area: true }
              ]}
              references={goal > 0 ? [{ value: goal, label: `Meta ${brlCompact(goal)}`, tone: 'warn' }] : []}
              yFormat={brlCompact}
              renderTooltip={(index) => {
                const day = index + 1;
                const current = daily.current[index];
                const previous = daily.previous[index];
                const projected = daily.projection[index];
                return (
                  <>
                    <p className="mb-1 text-[12px] text-text-muted">Dia {day}</p>
                    {current !== null && <TooltipRow tone="primary" label={currentLabel} value={brl(current)} />}
                    {current === null && projected !== null && (
                      <TooltipRow tone="primary" dashed label="Projeção (estimativa)" value={brl(projected)} />
                    )}
                    {previous !== null && <TooltipRow tone="muted" label={previousLabel} value={brl(previous)} />}
                    {current !== null && previous !== null && (
                      <p className={clsx('mt-1 text-[12px] tabular-nums', current >= previous ? 'text-ok' : 'text-danger')}>
                        {current >= previous ? '+' : '−'}
                        {brl(Math.abs(current - previous))} vs mesmo dia
                      </p>
                    )}
                  </>
                );
              }}
            />
          </div>
        </>
      ) : months.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-text-secondary">Sem histórico mensal para exibir.</p>
      ) : (
        <>
          <Legend
            items={[
              { label: 'Meses fechados', tone: 'primary' },
              { label: 'Mês atual (parcial)', tone: 'primary', style: 'dashed' },
              { label: 'Projeção de fechamento', tone: 'muted', style: 'dotted' },
              ...(goal > 0 ? [{ label: 'Meta do mês', tone: 'warn' as const, style: 'dotted' as const }] : [])
            ]}
          />
          <div className="mt-3">
            <LineChart
              ariaLabel="Faturamento mensal dos últimos meses"
              xLabels={monthly.labels}
              series={[
                { key: 'projected', label: 'Projeção', tone: 'muted', values: monthly.projected, style: 'dotted', dots: true },
                ...splitPartial('realized', 'Realizado', 'primary', monthly.realized, { area: true })
              ]}
              references={goal > 0 ? [{ value: goal, label: `Meta ${brlCompact(goal)}`, tone: 'warn' }] : []}
              yFormat={brlCompact}
              renderTooltip={(index) => {
                const point = months[index];
                const isCurrent = index === monthly.lastIndex;
                return (
                  <>
                    <p className="mb-1 text-[12px] text-text-muted">
                      {capitalize(monthName(point.month, true))}
                      {isCurrent ? ' · em andamento' : ''}
                    </p>
                    <TooltipRow tone="primary" label={isCurrent ? 'Realizado até hoje' : 'Realizado'} value={brl(point.revenue)} />
                    {isCurrent && <TooltipRow tone="muted" dashed label="Projeção (estimativa)" value={brl(board.projection.run_rate_revenue)} />}
                    <TooltipRow label="Pedidos" value={num(point.orders)} />
                    {!isCurrent && point.growth_pct !== null && (
                      <TooltipRow label="vs mês anterior" value={`${point.growth_pct >= 0 ? '+' : ''}${pct(point.growth_pct)}`} />
                    )}
                  </>
                );
              }}
            />
          </div>
          <p className="mt-2 text-[12px] text-text-muted">
            Crescimento entre meses fechados compara meses completos; o mês atual é comparado pelo mesmo trecho nos indicadores acima.
          </p>
        </>
      )}
    </Panel>
  );
};

// ─── Resumo comercial ─────────────────────────────────────────────────────────

const SellersSummary = ({ startDate, endDate, onOpen }: { startDate: string; endDate: string; onOpen: () => void }) => {
  const { data, isPending, error, refetch } = useSellersReport(startDate, endDate);
  const sellers = data?.sellers ?? [];
  const total = sellers.reduce((sum, seller) => sum + seller.revenue, 0);
  useExportSheets(
    'executive.sellers',
    useMemo(
      () =>
        data
          ? [
              {
                name: 'Vendedores do mês',
                columns: [
                  { label: 'Vendedor', width: 28 },
                  { label: 'Faturamento', kind: 'money' as const },
                  { label: 'Participação', kind: 'pct' as const, width: 12 },
                  { label: 'Vendas', kind: 'int' as const, width: 10 }
                ],
                rows: data.sellers.map((seller) => [seller.sellerName, seller.revenue, share(seller.revenue, total), seller.sales])
              }
            ]
          : null,
      [data, total]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Performance dos vendedores"
        subtitle="Mês atual · faturamento pago"
        action={
          <button type="button" onClick={onOpen} className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
            Detalhar <ChevronRight className="h-3.5 w-3.5" />
          </button>
        }
      />
      {isPending ? (
        <SkeletonBlock height={140} />
      ) : error ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar os vendedores.')} onRetry={() => void refetch()} />
      ) : (
        <HBarList
          items={sellers.slice(0, 5).map((seller) => ({
            key: seller.sellerId,
            label: seller.sellerName,
            value: seller.revenue,
            valueLabel: brlCompact(seller.revenue),
            detail: `${pct(share(seller.revenue, total))} do total · ${seller.sales} ${seller.sales === 1 ? 'venda' : 'vendas'}`
          }))}
          emptyLabel="Nenhuma venda no mês ainda."
        />
      )}
    </Panel>
  );
};

const PartnersSummary = ({ startDate, endDate, onOpen }: { startDate: string; endDate: string; onOpen: () => void }) => {
  const { partners, loading, error, refetch } = usePartnerStats(startDate, endDate);
  const totals = useMemo(() => summarizePartners(partners), [partners]);
  const top = partners.find((item) => item.revenue > 0) ?? null;
  useExportSheets(
    'executive.partners',
    useMemo(
      () =>
        loading || error
          ? null
          : [
              kpiSheet('Parceiros do mês', [
                { label: 'Receita atribuída', money: totals.revenue },
                { label: 'Parceiros com resultado', count: totals.active },
                { label: 'Leads', count: totals.leads },
                { label: 'Aquisições', count: totals.acquisitions },
                { label: 'Conversão', pct: totals.conversion },
                { label: 'Receita por lead', money: totals.leads > 0 ? totals.revenue / totals.leads : null },
                { label: 'Maior receita', money: top?.revenue ?? null, detail: top?.name }
              ])
            ],
      [loading, error, totals, top]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Performance dos parceiros"
        subtitle="Mês atual · receita atribuída"
        info={INFO.partnersMonth}
        action={
          <button type="button" onClick={onOpen} className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
            Detalhar <ChevronRight className="h-3.5 w-3.5" />
          </button>
        }
      />
      {loading ? (
        <SkeletonBlock height={140} />
      ) : error ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar os parceiros.')} onRetry={refetch} />
      ) : (
        <div className="space-y-4">
          <div>
            <p className="text-[24px] font-semibold tabular-nums text-text-primary">{brlCompact(totals.revenue)}</p>
            <p className="mt-0.5 text-[13px] text-text-secondary">
              {num(totals.active)} {totals.active === 1 ? 'parceiro' : 'parceiros'} com resultado · {num(totals.leads)} {totals.leads === 1 ? 'lead' : 'leads'} · {num(totals.acquisitions)} {totals.acquisitions === 1 ? 'aquisição' : 'aquisições'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-background/60 px-3 py-2.5">
              <p className="text-[12.5px] text-text-secondary">Conversão</p>
              <p className="mt-0.5 text-[17px] font-semibold tabular-nums text-text-primary">{pct(totals.conversion)}</p>
            </div>
            <div className="rounded-xl bg-background/60 px-3 py-2.5">
              <p className="text-[12.5px] text-text-secondary">Receita por lead</p>
              <p className="mt-0.5 text-[17px] font-semibold tabular-nums text-text-primary">
                {totals.leads > 0 ? brlCompact(totals.revenue / totals.leads) : '—'}
              </p>
            </div>
          </div>
          {top && (
            <p className="text-[13px] text-text-secondary">
              Maior receita: <span className="font-medium text-text-primary">{top.name}</span>{' '}
              <span className="tabular-nums">· {brlCompact(top.revenue)}</span>
            </p>
          )}
        </div>
      )}
    </Panel>
  );
};

// ─── Pontos de atenção ────────────────────────────────────────────────────────

const Alerts = () => {
  const { alerts, settled } = useAttentionAlerts();
  const { isRead, clear, history } = useAlertReads(alerts, settled);
  const [showHistory, setShowHistory] = useState(false);
  const pending = alerts.filter((alert) => !isRead(alert));
  useExportSheets(
    'executive.alerts',
    useMemo(
      () =>
        settled
          ? [
              {
                name: 'Pontos de atenção',
                columns: [{ label: 'Ponto de atenção', width: 36 }, { label: 'Detalhe', width: 50 }, { label: 'Valor', width: 16 }],
                rows: alerts.filter((alert) => !isRead(alert)).map((alert) => [alert.label, alert.detail, alert.value])
              }
            ]
          : null,
      [settled, alerts, isRead]
    )
  );

  return (
    <Panel className={!showHistory && pending.some((alert) => alert.tone === 'danger') ? 'border-danger/25 bg-danger/[0.03]' : undefined}>
      <PanelHeader
        title={showHistory ? 'Histórico de pontos de atenção' : 'Pontos de atenção'}
        subtitle={
          showHistory
            ? 'Pontos limpos, com o que mostravam na hora'
            : pending.length
              ? `${pending.length} ${pending.length === 1 ? 'pendente' : 'pendentes'} · também no sino do menu`
              : undefined
        }
        action={
          <div className="flex items-center gap-4">
            {!showHistory && pending.length > 0 && (
              <button
                type="button"
                onClick={() => clear(pending)}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Limpar tudo
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowHistory((current) => !current)}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-text-secondary hover:text-text-primary"
            >
              {showHistory ? (
                <>
                  <ArrowLeft className="h-3.5 w-3.5" /> Voltar
                </>
              ) : (
                <>
                  <History className="h-3.5 w-3.5" /> Histórico{history.length ? ` (${history.length})` : ''}
                </>
              )}
            </button>
          </div>
        }
      />
      {showHistory ? (
        <div className="-mx-3 max-h-[420px] overflow-y-auto [scrollbar-width:thin]">
          <AlertHistoryList items={history} />
        </div>
      ) : pending.length === 0 ? (
        <p className="text-[13px] text-text-secondary">Nenhum ponto de atenção pendente.</p>
      ) : (
        <ul className="divide-y divide-white/[0.06]">
          {pending.map((alert) => (
            <li key={alert.key} className="flex items-center gap-3 py-2.5">
              <Link to={alert.to ?? '/dashboard'} className="flex min-w-0 flex-1 items-center gap-3 rounded-md transition-colors hover:bg-white/[0.03]">
                <alert.icon className={clsx('h-4 w-4 shrink-0', alert.tone === 'danger' ? 'text-danger' : 'text-warn')} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] text-text-primary">{alert.label}</span>
                  <span className="block text-[12px] text-text-muted">{alert.detail}</span>
                </span>
                <Chip className={alert.tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-warn/10 text-warn'}>{alert.value}</Chip>
              </Link>
              <button
                type="button"
                onClick={() => clear([alert])}
                className="inline-flex shrink-0 items-center justify-end gap-1 text-[12px] font-medium text-text-secondary hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" /> Limpar
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

// ─── Aba ──────────────────────────────────────────────────────────────────────

const ExecutiveTab = ({ onTab }: { onTab: (tab: DashboardTab) => void }) => {
  const history = useMemo(() => lastMonthsRange(6), []);
  const previousToDate = useMemo(() => previousMonthToDate(), []);
  const monthStart = history.endDate.slice(0, 8) + '01';

  const scoreboard = useSalesScoreboard();
  const crmHistory = useCrmIndicators(history.startDate, history.endDate);
  const crmPrevious = useCrmIndicators(previousToDate.startDate, previousToDate.endDate);

  const board = scoreboard.data ?? null;
  const months = crmHistory.data?.monthly_series ?? [];
  const monthPoint = months.find((point) => board && point.month === board.reference.current_month) ?? null;
  const previousTotals = crmPrevious.data?.totals ?? null;

  if (scoreboard.isPending) {
    return (
      <div className="space-y-4">
        <SkeletonGrid count={8} className="grid-cols-2 lg:grid-cols-4" />
        <SkeletonBlock height={340} />
      </div>
    );
  }

  if (!board) {
    return (
      <ErrorState
        message={errorMessage(scoreboard.error, 'Não foi possível carregar o placar do mês.')}
        onRetry={() => void scoreboard.refetch()}
      />
    );
  }

  return (
    <div className="space-y-4">
      <ExecutiveKpis
        board={board}
        monthPoint={monthPoint}
        previousToDate={
          previousTotals
            ? { net_revenue: previousTotals.net_revenue, gross_margin_pct: previousTotals.gross_margin_pct, avg_ticket: previousTotals.avg_ticket }
            : null
        }
        previousToDateLabel={previousToDate.label}
      />

      {crmHistory.error && !crmHistory.data && (
        <ErrorState
          message={`Indicadores financeiros indisponíveis: ${errorMessage(crmHistory.error, 'falha ao carregar.')}`}
          onRetry={() => void crmHistory.refetch()}
        />
      )}

      <SalesEvolution board={board} months={months} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SellersSummary startDate={monthStart} endDate={history.endDate} onOpen={() => onTab('commercial')} />
        <PartnersSummary startDate={monthStart} endDate={history.endDate} onOpen={() => onTab('partners')} />
      </div>

      <Alerts />
    </div>
  );
};

export default ExecutiveTab;
