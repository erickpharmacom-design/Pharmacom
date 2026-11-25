import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SelectDropdown from '@/components/ui/SelectDropdown';
import { ChevronDown } from 'lucide-react';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD } from '@/styles/glass';
import { PARTNER_TYPE_LABELS, listPartnerCyclesByPeriod, type PartnerPeriodCycle } from '@/services/athletes.service';
import { lastDayOf } from '@/pages/finance/expenses';
import PartnerInfoTip from './PartnerInfoTip';

type CycleStatus = 'open' | 'overdue' | 'paid';
type CycleTab = 'all' | CycleStatus;

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const localToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const STATUS_LABEL: Record<CycleStatus, string> = { open: 'A vencer', overdue: 'Vencida', paid: 'Entregue' };
const STATUS_TONE: Record<CycleStatus, string> = { open: 'text-text-secondary', overdue: 'text-danger', paid: 'text-ok' };

const delivered = (cycle: PartnerPeriodCycle) => cycle.paidProducts + cycle.paidCash;
const missing = (cycle: PartnerPeriodCycle) => Math.max(0, Math.round((cycle.total - delivered(cycle)) * 100) / 100);
// Mesma conta do "Resultado por parceiro" do Início: vendas − CMV − custo entregue; retorno = resultado ÷ custo.
const resultOf = (cycle: PartnerPeriodCycle) => Math.round((cycle.salesAmount - cycle.salesCmv - delivered(cycle)) * 100) / 100;
const returnPct = (result: number, cost: number) => (cost > 0 ? (result / cost) * 100 : null);
const pct = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;
const signedTone = (value: number) => (value >= 0 ? 'text-ok' : 'text-danger');

const statusOf = (cycle: PartnerPeriodCycle, today: string): CycleStatus => (missing(cycle) === 0 ? 'paid' : cycle.endsAt < today ? 'overdue' : 'open');

const SummaryCard = ({ label, help, count, total, tone, onClick, active }: { label: string; help: string; count: number; total: number; tone: string; onClick: () => void; active: boolean }) => (
  <button type="button" onClick={onClick} aria-pressed={active} className={clsx('p-4 text-left', GLASS_CARD, active && 'border-primary/30')}>
    <span className="flex items-center gap-1.5 text-[13px] text-text-secondary">
      {label}
      <PartnerInfoTip text={help} />
    </span>
    <span className={clsx('mt-1 block text-[22px] font-semibold tabular-nums', tone)}>{brl(total)}</span>
    <span className="mt-0.5 block text-[12px] text-text-muted">
      {count} parceiro{count !== 1 ? 's' : ''}
    </span>
  </button>
);

/**
 * Permutas do período como contas a pagar: cada parceiro tem um ciclo por mês (vira no vencimento),
 * que nasce com nada entregue. Clicar abre o financeiro do parceiro para registrar a entrega.
 */
const PartnerCyclesPanel = ({ onOpenPartner }: { onOpenPartner: (partnerId: string) => void }) => {
  const today = useMemo(localToday, []);
  const [range, setRange] = useState({ start: `${today.slice(0, 7)}-01`, end: lastDayOf(today.slice(0, 7)) });
  const [tab, setTab] = useState<CycleTab>('all');
  // A lista começa fechada (é muita informação): abre pelo botão ou ao clicar num cartão.
  const [expanded, setExpanded] = useState(false);
  const pick = (next: CycleTab) => {
    setTab(next);
    setExpanded(true);
  };
  const query = useQuery({
    queryKey: ['partners', 'cycles-by-period', range.start, range.end],
    queryFn: () => listPartnerCyclesByPeriod(range.start, range.end),
    placeholderData: keepPreviousData
  });

  const cycles = query.data ?? [];
  const summary = useMemo(() => {
    const base = { open: { count: 0, total: 0 }, overdue: { count: 0, total: 0 }, paid: { count: 0, total: 0 } };
    for (const cycle of cycles) {
      const status = statusOf(cycle, today);
      base[status].count += 1;
      base[status].total += status === 'paid' ? delivered(cycle) : missing(cycle);
    }
    return base;
  }, [cycles, today]);
  const roi = useMemo(() => {
    const sales = cycles.reduce((sum, cycle) => sum + cycle.salesAmount, 0);
    const cost = cycles.reduce((sum, cycle) => sum + delivered(cycle), 0);
    const result = cycles.reduce((sum, cycle) => sum + resultOf(cycle), 0);
    return { sales, cost, result, pct: returnPct(result, cost) };
  }, [cycles]);
  const visible = tab === 'all' ? cycles : cycles.filter((cycle) => statusOf(cycle, today) === tab);

  return (
    <section className="space-y-4" aria-label="Permutas do período">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-text-secondary">
        <span className="mr-1 inline-flex items-center gap-1.5 text-[15px] font-semibold text-text-primary">
          Permutas do período
          <PartnerInfoTip text="Cada parceiro tem um ciclo por mês: no vencimento abre o seguinte, com o mesmo valor e nada entregue. Aqui aparecem os ciclos que vencem entre as datas escolhidas." />
        </span>
        <div className="w-36">
          <DateField value={range.start} onChange={(value) => setRange((current) => ({ start: value, end: value > current.end ? value : current.end }))} />
        </div>
        <span className="text-text-muted">até</span>
        <div className="w-36">
          <DateField value={range.end} onChange={(value) => setRange((current) => ({ start: value < current.start ? value : current.start, end: value }))} />
        </div>
      </div>

      {cycles.length > 0 && (
        <p className="text-[13px] text-text-secondary">
          Nos ciclos do período: vendas <span className="tabular-nums text-text-primary">{brl(roi.sales)}</span> · custo entregue{' '}
          <span className="tabular-nums text-text-primary">{brl(roi.cost)}</span> · resultado{' '}
          <span className={clsx('font-medium tabular-nums', signedTone(roi.result))}>{brl(roi.result)}</span>
          {roi.pct !== null && (
            <>
              {' '}· retorno <span className={clsx('font-medium tabular-nums', signedTone(roi.pct))}>{pct(roi.pct)}</span>
            </>
          )}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard label="A entregar no período" help="Ciclos que vencem no período e ainda não foram entregues por completo. O valor é o que falta entregar." {...summary.open} tone="text-text-primary" active={tab === 'open'} onClick={() => pick('open')} />
        <SummaryCard label="Vencidas" help="Ciclos que passaram do vencimento sem a permuta entregue por completo. O valor é o que faltou entregar." {...summary.overdue} tone={summary.overdue.count ? 'text-danger' : 'text-text-primary'} active={tab === 'overdue'} onClick={() => pick('overdue')} />
        <SummaryCard label="Entregues no período" help="Ciclos do período com a permuta entregue por completo (produtos + dinheiro). O valor é o total entregue." {...summary.paid} tone="text-ok" active={tab === 'paid'} onClick={() => pick('paid')} />
      </div>

      <div className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((current) => !current)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-text-primary"
          >
            <ChevronDown className={clsx('h-4 w-4 text-text-muted transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
            {expanded ? 'Esconder ciclos' : 'Ver ciclos'} ({visible.length})
            <span className="font-normal text-text-muted">· por data de vencimento</span>
          </button>
          <div className="w-48">
            <SelectDropdown
              value={tab}
              ariaLabel="Situação dos ciclos"
              placeholder="Todas"
              options={[
                { value: 'all', label: `Todas (${cycles.length})` },
                { value: 'open', label: `A entregar (${summary.open.count})` },
                { value: 'overdue', label: `Vencidas (${summary.overdue.count})` },
                { value: 'paid', label: `Entregues (${summary.paid.count})` }
              ]}
              onChange={(value) => pick(value as CycleTab)}
            />
          </div>
        </div>
        {!expanded ? null : query.isPending ? (
          <div className="mt-3 h-32 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : query.error && !query.data ? (
          <EmptyState
            title="Não foi possível carregar as permutas"
            description={query.error instanceof Error ? query.error.message : undefined}
            action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>}
          />
        ) : visible.length === 0 ? (
          <EmptyState title="Nenhuma permuta aqui" description="Os ciclos com vencimento no período aparecem nesta lista. Todo mês, no vencimento, abre o ciclo seguinte." />
        ) : (
          <ul className={clsx('mt-3 divide-y divide-white/[0.06] transition-opacity', query.isFetching && 'opacity-60')}>
            {visible.map((cycle) => {
              const status = statusOf(cycle, today);
              const partial = status !== 'paid' && delivered(cycle) > 0;
              const result = resultOf(cycle);
              const cycleReturn = returnPct(result, delivered(cycle));
              return (
                <li key={cycle.agreementId}>
                  <button
                    type="button"
                    disabled={!cycle.isActive}
                    onClick={() => onOpenPartner(cycle.partnerId)}
                    className="flex w-full items-center gap-3 py-2.5 text-left disabled:cursor-default"
                  >
                    <span className="w-12 shrink-0 text-[13px] tabular-nums text-text-muted">{br(cycle.endsAt).slice(0, 5)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-text-primary">{cycle.partnerName}</span>
                      <span className="block truncate text-[12px] text-text-muted">
                        {[
                          PARTNER_TYPE_LABELS[cycle.profileType].label,
                          cycle.startsAt ? `ciclo ${br(cycle.startsAt).slice(0, 5)} a ${br(cycle.endsAt).slice(0, 5)}` : null,
                          cycle.paidProducts > 0 ? `produtos ${brl(cycle.paidProducts)}` : null,
                          cycle.paidCash > 0 ? `dinheiro ${brl(cycle.paidCash)}` : null,
                          cycle.isActive ? null : 'parceiro desativado'
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      <span className="block truncate text-[12px] text-text-secondary">
                        Vendas no ciclo <span className="tabular-nums text-text-primary">{brl(cycle.salesAmount)}</span>
                        {cycle.salesCount > 0 && <span className="text-text-muted"> ({cycle.salesCount})</span>}
                        {' '}· resultado <span className={clsx('tabular-nums', signedTone(result))}>{brl(result)}</span>
                        {cycleReturn !== null && (
                          <>
                            {' '}· retorno <span className={clsx('font-medium tabular-nums', signedTone(cycleReturn))}>{pct(cycleReturn)}</span>
                          </>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[14px] font-medium tabular-nums text-text-primary">
                        {brl(delivered(cycle))} <span className="font-normal text-text-muted">de {brl(cycle.total)}</span>
                      </span>
                      <span className={clsx('block text-[12px]', STATUS_TONE[status])}>
                        {status === 'paid'
                          ? `Entregue${cycle.lastPaidOn ? ` ${br(cycle.lastPaidOn)}` : ''}`
                          : partial
                            ? `${STATUS_LABEL[status]} · parcial`
                            : STATUS_LABEL[status]}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};

export default PartnerCyclesPanel;
