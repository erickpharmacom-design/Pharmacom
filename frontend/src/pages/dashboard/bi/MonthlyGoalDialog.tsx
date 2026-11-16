import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, Lightbulb, ShieldAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
import ModalShell from '@/components/ui/ModalShell';
import { GLASS_CARD, GLASS_CARD_SELECTED, GLASS_DIVIDER, GLASS_INPUT, MODAL_BG } from '@/styles/glass';
import { saveMonthlyGoal, type GoalChange } from '@/services/monthly-goals.service';
import { dashboardKeys, errorMessage, useMonthlyGoals } from '../dashboardQueries';
import { brl, capitalize, monthName, pct } from './format';
import { readGoalChange, type GoalChangeReading } from './goalChanges';
import { Chip, ErrorState, SkeletonBlock, segmentCls } from './ui';
import Select from '@/components/ui/Select';

// ─── Meses e valores ──────────────────────────────────────────────────────────

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const addMonths = (month: string, delta: number) => {
  const [year, mon] = month.split('-').map(Number);
  return monthKey(new Date(year, mon - 1 + delta, 1));
};

/** "novembro de 2026" */
const monthLong = (month: string) => `${monthName(month, true)} de ${month.slice(0, 4)}`;
/** "nov/26" */
const monthShort = (month: string) => `${monthName(month)}/${month.slice(2, 4)}`;

/** Campo em centavos: só dígitos, exibido como moeda. */
const centsToText = (cents: string) => (cents ? brl(Number(cents) / 100) : '');
const valueToCents = (value: number) => (value > 0 ? String(Math.round(value * 100)) : '');

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// ─── Histórico ────────────────────────────────────────────────────────────────

const LEVEL_ROW: Record<GoalChangeReading['level'], string> = {
  ok: '',
  attention: 'bg-warn/[0.05]',
  alert: 'bg-danger/[0.06]'
};

const ChangeValues = ({ change, reading }: { change: GoalChange; reading: GoalChangeReading }) => {
  if (reading.kind === 'created') {
    return (
      <span>
        <span className="text-text-muted">Definida: </span>
        <span className="font-medium tabular-nums text-text-primary">{brl(change.newRevenueGoal ?? 0)}</span>
      </span>
    );
  }
  if (reading.kind === 'removed') {
    return (
      <span>
        <span className="text-text-muted">Removida </span>
        <span className="tabular-nums text-text-secondary line-through">{brl(change.oldRevenueGoal ?? 0)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className="tabular-nums text-text-secondary">{brl(change.oldRevenueGoal ?? 0)}</span>
      <ArrowRight className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
      <span className="font-medium tabular-nums text-text-primary">{brl(change.newRevenueGoal ?? 0)}</span>
      {reading.deltaPct !== null && (
        <Chip className={reading.kind === 'lowered' ? 'bg-danger/10 text-danger' : 'bg-ok/10 text-ok'}>
          {reading.deltaPct > 0 ? '+' : ''}
          {pct(reading.deltaPct)}
        </Chip>
      )}
    </span>
  );
};

const RevenueAtChange = ({ change, reading }: { change: GoalChange; reading: GoalChangeReading }) => (
  <span className="tabular-nums">
    {brl(change.revenueAtChange)}
    {reading.progressOfOldPct !== null && reading.timing !== 'before' && (
      <span className="text-text-muted"> · {pct(reading.progressOfOldPct, 0)} da meta anterior</span>
    )}
  </span>
);

const Reasons = ({ reading }: { reading: GoalChangeReading }) =>
  reading.reasons.length === 0 ? null : (
    <span className={clsx('inline-flex items-start gap-1 text-[12px] leading-snug', reading.level === 'alert' ? 'text-danger' : 'text-warn')}>
      {reading.level === 'alert' ? (
        <ShieldAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      {reading.reasons.join(' · ')}
    </span>
  );

const GoalHistory = ({ changes }: { changes: GoalChange[] }) => {
  const rows = useMemo(() => changes.map((change) => ({ change, reading: readGoalChange(change) })), [changes]);

  if (rows.length === 0) {
    return <p className="py-6 text-center text-[13px] text-text-muted">Nenhuma alteração registrada ainda.</p>;
  }

  return (
    <>
      {/* Celular: um cartão por alteração. */}
      <ul className="space-y-2 sm:hidden">
        {rows.map(({ change, reading }) => (
          <li key={change.id} className={clsx('space-y-1.5 px-3.5 py-3 text-[13px]', GLASS_CARD, LEVEL_ROW[reading.level])}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-text-primary">Meta de {monthShort(change.month)}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-text-muted">{dateTime(change.changedAt)}</span>
            </div>
            <ChangeValues change={change} reading={reading} />
            <p className="text-[12.5px] text-text-secondary">
              Faturado na hora: <RevenueAtChange change={change} reading={reading} />
            </p>
            <p className="truncate text-[12.5px] text-text-muted">{change.changedBy}</p>
            <Reasons reading={reading} />
          </li>
        ))}
      </ul>

      {/* Desktop: tabela. */}
      <div className={clsx('hidden overflow-hidden sm:block', GLASS_CARD)}>
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
              <th className="px-3.5 py-2.5 font-medium">Quando</th>
              <th className="px-3.5 py-2.5 font-medium">Meta de</th>
              <th className="px-3.5 py-2.5 font-medium">Alteração</th>
              <th className="px-3.5 py-2.5 font-medium">Faturado na hora</th>
              <th className="px-3.5 py-2.5 font-medium">Quem</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ change, reading }) => (
              <tr key={change.id} className={clsx('border-b align-top last:border-b-0', GLASS_DIVIDER, LEVEL_ROW[reading.level])}>
                <td className="whitespace-nowrap px-3.5 py-2.5 tabular-nums text-text-secondary">{dateTime(change.changedAt)}</td>
                <td className="whitespace-nowrap px-3.5 py-2.5 text-text-primary">{capitalize(monthShort(change.month))}</td>
                <td className="px-3.5 py-2.5">
                  <ChangeValues change={change} reading={reading} />
                  {reading.reasons.length > 0 && (
                    <div className="mt-1">
                      <Reasons reading={reading} />
                    </div>
                  )}
                </td>
                <td className="px-3.5 py-2.5 text-text-secondary">
                  <RevenueAtChange change={change} reading={reading} />
                </td>
                <td className="max-w-[180px] truncate px-3.5 py-2.5 text-text-secondary" title={change.changedBy}>
                  {change.changedBy}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

// ─── Janela ───────────────────────────────────────────────────────────────────

/**
 * Define a meta de faturamento do mês, com sugestões a partir das vendas dos meses fechados.
 * Toda alteração fica no histórico (o banco registra, inclusive as feitas fora do painel).
 */
const MonthlyGoalDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const thisMonth = monthKey(new Date());
  const [month, setMonth] = useState(thisMonth);
  const [cents, setCents] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [historyScope, setHistoryScope] = useState<'month' | 'all'>('all');
  const query = useMonthlyGoals(month, open);
  const data = query.data;

  useEffect(() => {
    if (open) setMonth(monthKey(new Date()));
  }, [open]);

  useEffect(() => {
    setCents('');
    setConfirmRemove(false);
  }, [month]);

  const currentGoal = data?.goals.find((goal) => goal.month === month)?.revenueGoal ?? null;
  const value = cents ? Number(cents) / 100 : null;
  const unchanged = value !== null && currentGoal !== null && Math.abs(value - currentGoal) < 0.005;
  const canSave = value !== null && value > 0 && !unchanged && !saving;

  // Do mês atual para trás 2 e para frente 3, mais qualquer mês que já tenha meta.
  const monthOptions = useMemo(() => {
    const set = new Set([-2, -1, 0, 1, 2, 3].map((delta) => addMonths(thisMonth, delta)));
    data?.goals.forEach((goal) => set.add(goal.month));
    set.add(month);
    return [...set].sort().reverse();
  }, [data?.goals, thisMonth, month]);

  const changes = useMemo(
    () => (historyScope === 'month' ? (data?.changes ?? []).filter((change) => change.month === month) : data?.changes ?? []),
    [data?.changes, historyScope, month]
  );
  const alertCount = useMemo(
    () => (data?.changes ?? []).filter((change) => readGoalChange(change).level === 'alert').length,
    [data?.changes]
  );

  const warning =
    month < thisMonth
      ? 'Este mês já fechou. Alterar a meta agora fica marcado como alerta no histórico.'
      : month === thisMonth && currentGoal !== null && value !== null && value < currentGoal
        ? 'Reduzir a meta com o mês em andamento fica marcado como alerta no histórico.'
        : null;

  const persist = async (revenueGoal: number | null) => {
    setSaving(true);
    try {
      const overview = await saveMonthlyGoal({ month, revenueGoal });
      queryClient.setQueryData(dashboardKeys.monthlyGoals(month), overview);
      await queryClient.invalidateQueries({ queryKey: [...dashboardKeys.all, 'monthlyGoals'] });
      await queryClient.invalidateQueries({ queryKey: dashboardKeys.scoreboard() });
      setCents('');
      setConfirmRemove(false);
      toast.success(revenueGoal === null ? 'Meta removida' : 'Meta salva', {
        description: `${capitalize(monthLong(month))}${revenueGoal === null ? '' : `: ${brl(revenueGoal)}`}.`
      });
    } catch (caught) {
      toast.error('Não foi possível salvar', { description: caught instanceof Error ? caught.message : 'Tente novamente.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Meta do mês" panelClassName={clsx('w-full sm:max-w-3xl', MODAL_BG)}>
      <div className="space-y-6">
        {/* Definir */}
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <label className="block">
              <span className="mb-1.5 block text-[12.5px] text-text-muted">Mês</span>
              <Select
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                className={clsx('h-10 w-full px-3 text-[14px] text-text-primary sm:w-56', GLASS_INPUT)}
              >
                {monthOptions.map((option) => (
                  <option key={option} value={option}>
                    {capitalize(monthLong(option))}
                    {option === thisMonth ? ' (atual)' : ''}
                  </option>
                ))}
              </Select>
            </label>
            <div className="sm:text-right">
              <p className="text-[12.5px] text-text-muted">Meta atual</p>
              <p className="text-[20px] font-semibold tabular-nums text-text-primary">
                {query.isLoading ? '…' : currentGoal === null ? <span className="text-[15px] font-normal text-text-muted">Sem meta</span> : brl(currentGoal)}
              </p>
            </div>
          </div>

          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
            onSubmit={(event) => {
              event.preventDefault();
              if (canSave && value !== null) void persist(value);
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">Nova meta de faturamento</span>
              <input
                inputMode="numeric"
                placeholder={currentGoal === null ? 'Meta de faturamento, ex.: R$ 50.000,00' : 'Novo valor da meta'}
                value={centsToText(cents)}
                onChange={(event) => setCents(event.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 13))}
                className={clsx('h-11 w-full px-3.5 text-[15px] tabular-nums text-text-primary placeholder:text-text-muted', GLASS_INPUT)}
              />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" disabled={!canSave} className="flex-1 sm:flex-none">
                {saving ? 'Salvando…' : currentGoal === null ? 'Definir meta' : 'Alterar meta'}
              </Button>
              {currentGoal !== null &&
                (confirmRemove ? (
                  <Button variant="danger" disabled={saving} onClick={() => void persist(null)}>
                    Confirmar remoção
                  </Button>
                ) : (
                  <Button variant="ghost" disabled={saving} onClick={() => setConfirmRemove(true)}>
                    Remover
                  </Button>
                ))}
            </div>
          </form>

          {warning && (
            <p className="flex items-start gap-1.5 text-[12.5px] leading-snug text-warn">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {warning}
            </p>
          )}

          {(data?.suggestions.length ?? 0) > 0 && (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[12.5px] text-text-muted">
                <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                Sugestões com base no faturamento dos meses fechados
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {data?.suggestions.map((suggestion) => {
                  const selected = cents === valueToCents(suggestion.value);
                  return (
                    <button
                      key={suggestion.kind}
                      type="button"
                      onClick={() => setCents(valueToCents(suggestion.value))}
                      title={`Faturamento de base: ${brl(suggestion.base)}`}
                      className={clsx(
                        'min-w-0 px-3 py-2 text-left transition-colors',
                        selected ? GLASS_CARD_SELECTED : clsx(GLASS_CARD, 'hover:border-white/[0.12] hover:bg-white/[0.04]')
                      )}
                    >
                      <span className="block truncate text-[12px] text-text-muted">{suggestion.label}</span>
                      <span className="block text-[14px] font-semibold tabular-nums text-text-primary">{brl(suggestion.value)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Histórico */}
        <section className={clsx('space-y-3 border-t pt-5', GLASS_DIVIDER)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-text-primary">
                Histórico de alterações
                {alertCount > 0 && <Chip className="bg-danger/10 text-danger">{alertCount} em alerta</Chip>}
              </h3>
              <p className="mt-0.5 text-[12.5px] text-text-muted">
                Toda mudança fica registrada, com quem alterou e quanto o mês já tinha faturado na hora.
              </p>
            </div>
            <div className="flex rounded-lg bg-white/[0.04] p-0.5">
              <button type="button" className={segmentCls(historyScope === 'all')} onClick={() => setHistoryScope('all')}>
                Todos os meses
              </button>
              <button type="button" className={segmentCls(historyScope === 'month')} onClick={() => setHistoryScope('month')}>
                {capitalize(monthShort(month))}
              </button>
            </div>
          </div>

          {query.error && !data ? (
            <ErrorState message={errorMessage(query.error, 'Falha ao carregar as metas.')} onRetry={() => void query.refetch()} />
          ) : !data ? (
            <SkeletonBlock height={160} />
          ) : (
            <GoalHistory changes={changes} />
          )}
        </section>
      </div>
    </ModalShell>
  );
};

export default MonthlyGoalDialog;
