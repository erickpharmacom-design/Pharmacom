import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Copy } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import MoneyInput from '@/components/ui/MoneyInput';
import { GLASS_CARD, GLASS_DIVIDER } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { getBudget, saveBudget, type BudgetLine } from '@/services/expenses.service';
import { MonthField } from './ExpenseDialogs';
import { CATEGORIES, monthLong, type ExpenseCategory } from './expenses';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (value: number | null) => (value === null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`);

type Draft = Partial<Record<ExpenseCategory, number | null>>;

const ExecutionBar = ({ line }: { line: Pick<BudgetLine, 'budgeted' | 'realized' | 'committed' | 'overBudget' | 'overWithCommitted'> }) => {
  if (!line.budgeted) return <div className="h-1.5 rounded-full bg-white/[0.05]" />;
  const realized = Math.min((line.realized / line.budgeted) * 100, 100);
  const committed = Math.min((line.committed / line.budgeted) * 100, 100 - realized);
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
      <div className={clsx('h-full', line.overBudget ? 'bg-danger' : 'bg-primary')} style={{ width: `${realized}%` }} />
      <div className={clsx('h-full', line.overWithCommitted ? 'bg-warn/60' : 'bg-primary/35')} style={{ width: `${committed}%` }} />
    </div>
  );
};

const BudgetPage = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const [month, setMonth] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['finance', 'budget', month ?? 'current'],
    queryFn: () => getBudget(month ?? undefined),
    placeholderData: keepPreviousData
  });
  const budget = query.data;
  const shownMonth = month ?? budget?.currentMonth ?? '';
  const canEdit = can('budget', 'edit');

  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!budget) return;
    setDraft(Object.fromEntries(budget.lines.map((line) => [line.category, line.budgeted])));
  }, [budget]);

  const dirty = useMemo(() => Boolean(budget?.lines.some((line) => (draft[line.category] ?? null) !== line.budgeted)), [budget, draft]);
  const hasPrevious = Object.keys(budget?.previous ?? {}).length > 0;
  const over = budget?.lines.filter((line) => line.overBudget) ?? [];

  const save = async () => {
    if (!budget) return;
    setSaving(true);
    try {
      await saveBudget(
        budget.month,
        budget.lines.map((line) => ({ category: line.category, amount: draft[line.category] ?? null }))
      );
      toast.success('Orçamento salvo.');
      await queryClient.invalidateQueries({ queryKey: ['finance', 'budget'] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orçamento"
        description="Orçado por categoria no mês, comparado com o realizado e o comprometido"
        action={
          shownMonth ? (
            <div className="w-44">
              <MonthField value={shownMonth} onChange={(value) => setMonth(value === budget?.currentMonth ? null : value)} />
            </div>
          ) : undefined
        }
      />

      {query.isPending ? (
        <div className={clsx('h-64 animate-pulse', GLASS_CARD)} />
      ) : !budget ? (
        <EmptyState
          title="Não foi possível carregar o orçamento"
          description={query.error instanceof Error ? query.error.message : undefined}
          action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>}
        />
      ) : (
        <>
          {over.length > 0 && (
            <p className="flex items-start gap-2 rounded-xl bg-danger/10 px-4 py-3 text-[13.5px] text-danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Acima do orçado em {monthLong(budget.month)}: {over.map((line) => CATEGORIES.find((item) => item.value === line.category)?.label).join(', ')}.
            </p>
          )}

          <section className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold text-text-primary">{monthLong(budget.month).replace(/^./, (char) => char.toUpperCase())}</h2>
                <p className="mt-0.5 text-[12.5px] text-text-muted">
                  Realizado = despesas da competência já vencidas ou pagas. Comprometido = lançadas para vencer depois de hoje.
                </p>
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!hasPrevious}
                    onClick={() => setDraft(Object.fromEntries(CATEGORIES.map((item) => [item.value, budget.previous[item.value] ?? null])))}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar do mês anterior
                  </Button>
                  <Button variant="primary" size="sm" disabled={!dirty || saving} onClick={() => void save()}>
                    {saving ? 'Salvando…' : 'Salvar orçamento'}
                  </Button>
                </div>
              )}
            </div>

            <div className="hidden grid-cols-[minmax(0,1.3fr)_150px_repeat(4,minmax(0,1fr))] gap-3 px-1 pb-2 text-[12px] font-medium text-text-muted md:grid">
              <span>Categoria</span>
              <span>Orçado</span>
              <span className="text-right">Realizado</span>
              <span className="text-right">Comprometido</span>
              <span className="text-right">Saldo</span>
              <span className="text-right">Execução</span>
            </div>
            <ul className="divide-y divide-white/[0.06]">
              {budget.lines.map((line) => {
                const info = CATEGORIES.find((item) => item.value === line.category);
                return (
                  <li key={line.category} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 py-3 md:grid-cols-[minmax(0,1.3fr)_150px_repeat(4,minmax(0,1fr))]">
                    <span className="col-span-2 min-w-0 md:col-span-1">
                      <span className="block text-[14px] text-text-primary">{info?.label}</span>
                      <span className="mt-1 block md:pr-6">
                        <ExecutionBar line={line} />
                      </span>
                    </span>
                    <span className="col-span-2 md:col-span-1">
                      {canEdit ? (
                        <MoneyInput
                          value={draft[line.category] ?? null}
                          onChange={(value) => setDraft((current) => ({ ...current, [line.category]: value }))}
                          placeholder="Sem orçado"
                          className="h-9"
                        />
                      ) : (
                        <span className="text-[14px] tabular-nums text-text-primary">{line.budgeted === null ? '—' : brl(line.budgeted)}</span>
                      )}
                    </span>
                    {[
                      ['Realizado', brl(line.realized), line.overBudget ? 'text-danger' : 'text-text-primary'],
                      ['Comprometido', brl(line.committed), 'text-text-secondary'],
                      ['Saldo', line.balance === null ? '—' : brl(line.balance), line.balance !== null && line.balance < 0 ? 'text-danger' : 'text-text-primary'],
                      ['Execução', pct(line.executionPct), line.overBudget ? 'font-semibold text-danger' : 'text-text-primary']
                    ].map(([label, value, tone]) => (
                      <span key={label} className="flex items-baseline justify-between gap-2 md:block md:text-right">
                        <span className="text-[12px] text-text-muted md:hidden">{label}</span>
                        <span className={clsx('text-[14px] tabular-nums', tone)}>{value}</span>
                      </span>
                    ))}
                  </li>
                );
              })}
            </ul>
            <div className={clsx('mt-1 grid grid-cols-2 gap-3 border-t pt-3 text-[14px] font-semibold md:grid-cols-[minmax(0,1.3fr)_150px_repeat(4,minmax(0,1fr))]', GLASS_DIVIDER)}>
              <span className="text-text-primary">Total</span>
              <span className="tabular-nums text-text-primary">{budget.totals.budgeted === null ? '—' : brl(budget.totals.budgeted)}</span>
              <span className="tabular-nums text-text-primary md:text-right">{brl(budget.totals.realized)}</span>
              <span className="tabular-nums text-text-secondary md:text-right">{brl(budget.totals.committed)}</span>
              <span className={clsx('tabular-nums md:text-right', (budget.totals.balance ?? 0) < 0 ? 'text-danger' : 'text-text-primary')}>
                {budget.totals.balance === null ? '—' : brl(budget.totals.balance)}
              </span>
              <span className="tabular-nums text-text-primary md:text-right">{pct(budget.totals.executionPct)}</span>
            </div>
            <p className="mt-3 text-[12px] text-text-muted">
              Pagamentos em dinheiro a parceiros contam em Marketing. Execução acima de 100% vira ponto de atenção no sino.
            </p>
          </section>
        </>
      )}
    </div>
  );
};

export default BudgetPage;
