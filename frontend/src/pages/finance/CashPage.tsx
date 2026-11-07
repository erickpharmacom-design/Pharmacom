import { Fragment, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Target } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Tabs from '@/components/ui/Tabs';
import { GLASS_CARD } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { LineChart, TooltipRow } from '@/pages/dashboard/bi/charts';
import { DecimalInput } from '@/pages/purchases/PurchaseDialogs';
import {
  getCashOverview,
  getProjection,
  INFLOW_LABELS,
  OUTFLOW_LABELS,
  saveProjectionSettings,
  type CashOverview,
  type FlowKind,
  type Projection
} from '@/services/finance-reports.service';
import { MonthField } from './ExpenseDialogs';
import FinanceGoalsDialog from './FinanceGoalsDialog';
import { monthLong } from './expenses';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlShort = (value: number) =>
  Math.abs(value) >= 1000 ? `R$ ${(value / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : brl(value);
const br = (iso: string) => iso.split('-').reverse().join('/');
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthShort = (yyyyMm: string) => `${MONTHS[Number(yyyyMm.slice(5, 7)) - 1]}/${yyyyMm.slice(2, 4)}`;
const capital = (text: string) => text.replace(/^./, (char) => char.toUpperCase());

const Stat = ({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: 'danger' | 'warn' | 'ok' }) => (
  <div className={clsx('p-4', GLASS_CARD)}>
    <span className="block text-[12.5px] text-text-muted">{label}</span>
    <span
      className={clsx(
        'mt-1 block text-[20px] font-semibold tabular-nums',
        tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ok' : 'text-text-primary'
      )}
    >
      {value}
    </span>
    {detail && <span className="text-[12.5px] text-text-secondary">{detail}</span>}
  </div>
);

// ─── Caixa do mês (RN-80) ─────────────────────────────────────────────────────

const MonthTable = ({ data }: { data: CashOverview }) => {
  const columns = [...data.accounts, data.consolidated];
  const used = (kinds: FlowKind[]) => kinds.filter((kind) => columns.some((column) => column.flows[kind] !== 0));
  const inflows = used(Object.keys(INFLOW_LABELS) as FlowKind[]);
  const outflows = used(Object.keys(OUTFLOW_LABELS) as FlowKind[]);
  const label = (kind: FlowKind) => (INFLOW_LABELS as Record<string, string>)[kind] ?? (OUTFLOW_LABELS as Record<string, string>)[kind];
  const row = (title: string, values: number[], kind: 'base' | 'in' | 'out' | 'total' = 'base') => (
    <tr className={clsx(kind === 'total' && 'border-t border-white/[0.08] font-semibold')}>
      <td className={clsx('px-3 py-2', kind === 'in' || kind === 'out' ? 'pl-6 text-text-secondary' : 'text-text-primary')}>{title}</td>
      {values.map((value, index) => (
        <td
          key={index}
          className={clsx(
            'px-3 py-2 text-right tabular-nums',
            index === values.length - 1 && 'bg-white/[0.025]',
            kind === 'out' && value ? 'text-text-secondary' : 'text-text-primary',
            kind === 'total' && value < 0 && 'text-danger'
          )}
        >
          {kind === 'out' && value ? `− ${brl(value)}` : brl(value)}
        </td>
      ))}
    </tr>
  );
  return (
    <div className={clsx('overflow-x-auto', GLASS_CARD)}>
      <table className="w-full min-w-[640px] text-[13px]">
        <thead className="text-left text-[12px] text-text-muted">
          <tr>
            <th className="px-3 py-2.5 font-medium">{capital(monthLong(data.month))}</th>
            {columns.map((column) => (
              <th key={column.accountId ?? 'all'} className={clsx('px-3 py-2.5 text-right font-medium', column.accountId === null && 'bg-white/[0.025] text-text-primary')}>
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {row('Saldo inicial', columns.map((column) => column.opening))}
          <tr>
            <td colSpan={columns.length + 1} className="px-3 pb-1 pt-3 text-[12px] font-medium uppercase tracking-wide text-ok/80">
              Entradas
            </td>
          </tr>
          {inflows.length === 0 ? (
            <tr>
              <td colSpan={columns.length + 1} className="px-6 py-1.5 text-text-muted">
                Nenhuma entrada no mês.
              </td>
            </tr>
          ) : (
            inflows.map((kind) => <Fragment key={kind}>{row(label(kind), columns.map((column) => column.flows[kind]), 'in')}</Fragment>)
          )}
          <tr>
            <td colSpan={columns.length + 1} className="px-3 pb-1 pt-3 text-[12px] font-medium uppercase tracking-wide text-danger/80">
              Saídas
            </td>
          </tr>
          {outflows.length === 0 ? (
            <tr>
              <td colSpan={columns.length + 1} className="px-6 py-1.5 text-text-muted">
                Nenhuma saída no mês.
              </td>
            </tr>
          ) : (
            outflows.map((kind) => <Fragment key={kind}>{row(label(kind), columns.map((column) => column.flows[kind]), 'out')}</Fragment>)
          )}
          {row('Variação do mês', columns.map((column) => column.change), 'total')}
          {row('Saldo final', columns.map((column) => column.closing), 'total')}
        </tbody>
      </table>
    </div>
  );
};

const HistoryTable = ({ data }: { data: CashOverview }) => {
  // Meses antes de abrir as contas (tudo zero) ficam de fora.
  const first = data.history.findIndex((row) => row.inflow || row.outflow || row.closing);
  const months = first < 0 ? data.history.slice(-1) : data.history.slice(first);
  return (
  <section className={clsx('p-4 sm:p-5', GLASS_CARD)}>
    <h3 className="text-[15px] font-semibold text-text-primary">Mês a mês</h3>
    <p className="mt-0.5 text-[12.5px] text-text-muted">Consolidado das contas, sem transferências entre elas.</p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[560px] text-[13px]">
        <thead className="text-left text-[12px] text-text-muted">
          <tr>
            <th className="py-2 font-medium">Mês</th>
            <th className="py-2 text-right font-medium">Entradas</th>
            <th className="py-2 text-right font-medium">Saídas</th>
            <th className="py-2 text-right font-medium">Variação</th>
            <th className="py-2 text-right font-medium">Saldo final</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {[...months].reverse().map((row) => {
            const change = row.inflow - row.outflow;
            return (
              <tr key={row.month}>
                <td className="py-2 text-text-primary">{capital(monthShort(row.month))}</td>
                <td className="py-2 text-right tabular-nums text-text-secondary">{brl(row.inflow)}</td>
                <td className="py-2 text-right tabular-nums text-text-secondary">{brl(row.outflow)}</td>
                <td className={clsx('py-2 text-right tabular-nums', change < 0 ? 'text-danger' : 'text-text-primary')}>{brl(change)}</td>
                <td className={clsx('py-2 text-right font-medium tabular-nums', row.closing < 0 ? 'text-danger' : 'text-text-primary')}>{brl(row.closing)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  </section>
  );
};

// ─── Próximos 91 dias (RN-81, RN-82) ──────────────────────────────────────────

const ForecastView = ({ data }: { data: CashOverview }) => {
  const days = data.forecast.days;
  const labels = days.map((day) => `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}`);
  const values = days.map((day) => day.balance);
  const minValue = Math.min(0, ...values, data.goals.cashMin ?? 0);
  const upcoming = days.filter((day) => day.events.length > 0).slice(0, 25);
  return (
    <div className="space-y-4">
      <section className={clsx('p-4 sm:p-5', GLASS_CARD)}>
        <h3 className="text-[15px] font-semibold text-text-primary">Saldo previsto dia a dia</h3>
        <p className="mt-0.5 text-[12.5px] text-text-muted">
          Saldo de hoje + fiados a receber pelo vencimento − despesas em aberto (recorrências e lançamentos). Despesa vencida entra hoje; fiado vencido não entra.
        </p>
        <div className="mt-4">
          <LineChart
            xLabels={labels}
            series={[{ key: 'balance', label: 'Saldo previsto', tone: 'primary', values, area: true }]}
            references={[
              ...(data.goals.cashMin !== null ? [{ value: data.goals.cashMin, label: 'Saldo mínimo', tone: 'warn' as const }] : []),
              ...(minValue < 0 ? [{ value: 0, label: 'Zero', tone: 'danger' as const }] : [])
            ]}
            yMin={minValue < 0 ? minValue * 1.1 : 0}
            yFormat={brlShort}
            xTickEvery={14}
            ariaLabel="Saldo previsto nos próximos 91 dias"
            renderTooltip={(index) => (
              <>
                <p className="mb-1 text-[12px] text-text-muted">{br(days[index].date)}</p>
                <TooltipRow tone="primary" label="Saldo" value={brl(days[index].balance)} />
                {days[index].inflow > 0 && <TooltipRow tone="ok" label="Entra" value={brl(days[index].inflow)} />}
                {days[index].outflow > 0 && <TooltipRow tone="danger" label="Sai" value={brl(days[index].outflow)} />}
              </>
            )}
          />
        </div>
      </section>
      <section className={clsx('p-4 sm:p-5', GLASS_CARD)}>
        <h3 className="text-[15px] font-semibold text-text-primary">Próximos lançamentos</h3>
        {upcoming.length === 0 ? (
          <p className="mt-2 text-[13px] text-text-muted">Nada lançado para os próximos 91 dias.</p>
        ) : (
          <ul className="mt-2 divide-y divide-white/[0.06]">
            {upcoming.map((day) =>
              day.events.map((event, index) => (
                <li key={`${day.date}-${index}`} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <span className="min-w-0">
                    <span className="block truncate text-text-primary">{event.label}</span>
                    <span className="text-[12px] text-text-muted">{day.date === data.today ? 'Hoje' : br(day.date)}</span>
                  </span>
                  <span className={clsx('shrink-0 tabular-nums', event.type === 'in' ? 'text-ok' : 'text-text-primary')}>
                    {event.type === 'in' ? '+' : '−'} {brl(event.amount)}
                  </span>
                </li>
              ))
            )}
          </ul>
        )}
      </section>
    </div>
  );
};

// ─── Projeção de 6 meses (RN-84) ──────────────────────────────────────────────

type Scenario = 'pessimistic' | 'base' | 'optimistic';
const SCENARIO_LABEL: Record<Scenario, string> = { pessimistic: 'Pessimista', base: 'Base', optimistic: 'Otimista' };

const ProjectionView = ({ canEdit }: { canEdit: boolean }) => {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['finance', 'projection'], queryFn: getProjection });
  const [scenario, setScenario] = useState<Scenario>('base');
  const [draft, setDraft] = useState<Projection['settings'] | null>(null);
  const [busy, setBusy] = useState(false);
  const data = query.data;
  useEffect(() => {
    if (data) setDraft(data.settings);
  }, [data]);
  if (query.isPending) return <div className={clsx('h-64 animate-pulse', GLASS_CARD)} />;
  if (!data || !draft) return <EmptyState title="Não foi possível carregar a projeção" description={query.error instanceof Error ? query.error.message : undefined} />;
  const rows = data.scenarios[scenario];
  const growth = { pessimistic: data.settings.pessimisticPct, base: data.settings.basePct, optimistic: data.settings.optimisticPct }[scenario];
  const dirty = draft.pessimisticPct !== data.settings.pessimisticPct || draft.basePct !== data.settings.basePct || draft.optimisticPct !== data.settings.optimisticPct;
  const save = async () => {
    setBusy(true);
    try {
      await saveProjectionSettings(draft);
      toast.success('Cenários salvos.');
      await queryClient.invalidateQueries({ queryKey: ['finance', 'projection'] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };
  const lines: Array<[string, (row: (typeof rows)[number]) => number, 'base' | 'out' | 'total']> = [
    ['Receita bruta', (row) => row.revenue, 'base'],
    ['Devoluções e descontos', (row) => row.deductions, 'out'],
    ['Impostos', (row) => row.taxes, 'out'],
    ['CMV (margem atual)', (row) => row.cmv, 'out'],
    ['Etiquetas e parceiros', (row) => row.variable, 'out'],
    ['Despesas lançadas', (row) => row.expenses, 'out'],
    ['Resultado', (row) => row.result, 'total'],
    ['Retirada de sócios', (row) => row.withdrawals, 'out'],
    ['Caixa no fim do mês', (row) => row.cash, 'total']
  ];
  return (
    <div className="space-y-4">
      <section className={clsx('flex flex-wrap items-end justify-between gap-4 p-4 sm:p-5', GLASS_CARD)}>
        <div>
          <h3 className="text-[15px] font-semibold text-text-primary">Cenários</h3>
          <p className="mt-0.5 max-w-xl text-[12.5px] text-text-muted">
            Crescimento mensal da receita sobre a média de {data.base.months.map(monthShort).join(', ')} ({brl(data.base.grossRevenue)}/mês). CMV e impostos pela proporção desses meses; despesas pelo que já está lançado (recorrências e lançamentos futuros). Começa no saldo de hoje, {brl(data.startCash)}.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {(['pessimistic', 'base', 'optimistic'] as Scenario[]).map((key) => {
            const field = key === 'pessimistic' ? 'pessimisticPct' : key === 'base' ? 'basePct' : 'optimisticPct';
            return (
              <label key={key} className="w-24">
                <span className="mb-1 block text-[12px] text-text-muted">{SCENARIO_LABEL[key]} (% a.m.)</span>
                <DecimalInput value={draft[field]} onChange={(value) => setDraft({ ...draft, [field]: value ?? 0 })} className="h-9" />
              </label>
            );
          })}
          {canEdit && (
            <Button variant="primary" size="sm" disabled={!dirty || busy} onClick={() => void save()} className="h-9">
              {busy ? 'Salvando…' : 'Salvar'}
            </Button>
          )}
        </div>
      </section>

      <Tabs
        value={scenario}
        onChange={(value) => setScenario(value as Scenario)}
        items={(['pessimistic', 'base', 'optimistic'] as Scenario[]).map((key) => ({ value: key, label: SCENARIO_LABEL[key] }))}
        rightSlot={<span className="text-[12.5px] text-text-muted">Receita {growth >= 0 ? '+' : ''}{growth.toLocaleString('pt-BR')}% ao mês</span>}
      />

      <div className={clsx('overflow-x-auto', GLASS_CARD)}>
        <table className="w-full min-w-[760px] text-[13px]">
          <thead className="text-left text-[12px] text-text-muted">
            <tr>
              <th className="px-3 py-2.5 font-medium" />
              {rows.map((row) => (
                <th key={row.month} className="px-3 py-2.5 text-right font-medium">
                  {capital(monthShort(row.month))}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([label, pick, kind]) => (
              <tr key={label} className={clsx(kind === 'total' && 'border-t border-white/[0.08] font-semibold')}>
                <td className={clsx('px-3 py-2', kind === 'out' ? 'pl-6 text-text-secondary' : 'text-text-primary')}>{label}</td>
                {rows.map((row) => {
                  const value = pick(row);
                  return (
                    <td key={row.month} className={clsx('px-3 py-2 text-right tabular-nums', kind === 'total' && value < 0 ? 'text-danger' : kind === 'out' ? 'text-text-secondary' : 'text-text-primary')}>
                      {kind === 'out' && value ? `− ${brl(value)}` : brl(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12.5px] text-text-muted">É uma projeção: o realizado (DRE e caixa) não muda com o cenário. Compras de estoque não entram à parte; o CMV representa a reposição do que for vendido.</p>
    </div>
  );
};

// ─── Página ───────────────────────────────────────────────────────────────────

type View = 'month' | 'forecast' | 'projection';

const CashPage = () => {
  const { can } = useAccess();
  const [month, setMonth] = useState<string | null>(null);
  const [view, setView] = useState<View>('month');
  const [goalsOpen, setGoalsOpen] = useState(false);
  const query = useQuery({ queryKey: ['finance', 'cash', month ?? 'current'], queryFn: () => getCashOverview(month ?? undefined), placeholderData: keepPreviousData });
  const data = query.data;
  const current = data?.today.slice(0, 7) ?? '';
  const shown = month ?? current;

  const runwayTone = useMemo(() => {
    if (!data || data.runway.months === null || data.goals.runwayMinMonths === null) return undefined;
    return data.runway.months < data.goals.runwayMinMonths ? ('warn' as const) : undefined;
  }, [data]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Caixa"
        description="Dinheiro nas contas, compromissos, os próximos 91 dias e a projeção de 6 meses"
        action={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => setGoalsOpen(true)}>
              <Target className="h-4 w-4" /> Metas
            </Button>
            {view === 'month' && shown && (
              <div className="w-44">
                <MonthField value={shown} max={current} onChange={(value) => setMonth(value === current ? null : value)} />
              </div>
            )}
          </div>
        }
      />

      {query.isPending ? (
        <div className={clsx('h-64 animate-pulse', GLASS_CARD)} />
      ) : !data ? (
        <EmptyState
          title="Não foi possível carregar o caixa"
          description={query.error instanceof Error ? query.error.message : undefined}
          action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Saldo hoje" value={brl(data.balance)} detail="Soma das contas ativas" tone={data.balance < 0 ? 'danger' : undefined} />
            <Stat
              label="Saldo após compromissos"
              value={brl(data.commitments.after)}
              detail={`+ ${brlShort(data.commitments.receivables)} a receber − ${brlShort(data.commitments.payables)} a pagar até ${br(data.commitments.horizon)}`}
              tone={data.commitments.after < 0 ? 'danger' : undefined}
            />
            <Stat
              label="Menor saldo em 91 dias"
              value={brl(data.forecast.minBalance)}
              detail={
                data.forecast.shortfall
                  ? `em ${br(data.forecast.minDate)} · faltam ${brl(data.forecast.shortfall)} para o mínimo`
                  : `em ${br(data.forecast.minDate)}${data.goals.cashMin !== null ? ' · acima do mínimo' : ''}`
              }
              tone={data.forecast.minBalance < 0 ? 'danger' : data.forecast.shortfall ? 'warn' : undefined}
            />
            <Stat
              label="Runway"
              value={data.runway.months === null ? 'Não se aplica' : `${data.runway.months.toLocaleString('pt-BR')} meses`}
              detail={
                data.runway.months === null
                  ? 'Sem saída líquida nos últimos 3 meses'
                  : `Saída líquida média de ${brl(data.runway.avgNetOutflow)}/mês${data.goals.runwayMinMonths !== null ? ` · mínimo ${data.goals.runwayMinMonths} meses` : ''}`
              }
              tone={runwayTone}
            />
          </div>
          {(data.commitments.overdueReceivables > 0 || data.commitments.overduePayables > 0) && (
            <p className="rounded-xl bg-warn/10 px-4 py-2.5 text-[13px] text-warn">
              {[
                data.commitments.overduePayables > 0 ? `${brl(data.commitments.overduePayables)} em despesas vencidas (entram hoje na previsão)` : null,
                data.commitments.overdueReceivables > 0 ? `${brl(data.commitments.overdueReceivables)} em fiado vencido (fora da previsão)` : null
              ]
                .filter(Boolean)
                .join(' · ')}
              .
            </p>
          )}

          <Tabs
            value={view}
            onChange={(value) => setView(value as View)}
            items={[
              { value: 'month', label: 'Caixa do mês' },
              { value: 'forecast', label: 'Próximos 91 dias' },
              { value: 'projection', label: 'Projeção 6 meses' }
            ]}
          />

          {view === 'month' && (
            <div className="space-y-4">
              <MonthTable data={data} />
              <HistoryTable data={data} />
            </div>
          )}
          {view === 'forecast' && <ForecastView data={data} />}
          {view === 'projection' && <ProjectionView canEdit={can('cash', 'edit')} />}
        </>
      )}
      <FinanceGoalsDialog open={goalsOpen} canEdit={can('goals', 'edit')} onClose={() => setGoalsOpen(false)} />
    </div>
  );
};

export default CashPage;
