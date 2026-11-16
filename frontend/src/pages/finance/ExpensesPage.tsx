import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Paperclip, Pencil, Plus, Repeat } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Tabs from '@/components/ui/Tabs';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_INPUT } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { endRecurrence, getExpenses, getRecurrences, type Expense, type Recurrence } from '@/services/expenses.service';
import { ExpenseDialog, ExpenseDrawer, PayDialog, RecurrenceDialog, useExpenseCategories } from './ExpenseDialogs';
import {
  categoryOptions,
  expenseCategoryName,
  inTab,
  installmentTag,
  kindLabel,
  lastDayOf,
  lastInstallmentDate,
  matchesCategoryFilter,
  monthShort,
  payablesSummary,
  remaining,
  STATUS_LABELS,
  type PayablesTab
} from './expenses';
import Select from '@/components/ui/Select';

const expenseKeys = {
  all: ['finance'] as const,
  list: (start: string, end: string) => ['finance', 'expenses', start, end] as const,
  recurrences: ['finance', 'recurrences'] as const
};

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.split('-').reverse().join('/');
const localToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const STATUS_TONE = { open: 'text-text-secondary', overdue: 'text-danger', paid: 'text-ok' } as const;

const SummaryCard = ({ label, count, total, tone, onClick, active }: { label: string; count: number; total: number; tone: string; onClick: () => void; active: boolean }) => (
  <button type="button" onClick={onClick} aria-pressed={active} className={clsx('p-4 text-left', GLASS_CARD, active && 'border-primary/30')}>
    <span className="block text-[13px] text-text-secondary">{label}</span>
    <span className={clsx('mt-1 block text-[22px] font-semibold tabular-nums', tone)}>{brl(total)}</span>
    <span className="mt-0.5 block text-[12px] text-text-muted">
      {count} despesa{count !== 1 ? 's' : ''}
    </span>
  </button>
);

// ─── Contas a pagar ───────────────────────────────────────────────────────────

const Payables = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const initialToday = useMemo(localToday, []);
  const [range, setRange] = useState({ start: `${initialToday.slice(0, 7)}-01`, end: lastDayOf(initialToday.slice(0, 7)) });
  const [tab, setTab] = useState<PayablesTab>('all');
  const [category, setCategory] = useState('');
  const customs = useExpenseCategories();
  const query = useQuery({
    queryKey: expenseKeys.list(range.start, range.end),
    queryFn: () => getExpenses(range.start, range.end),
    placeholderData: keepPreviousData
  });
  const today = query.data?.today || initialToday;
  const accounts = query.data?.accounts ?? [];

  const [dialog, setDialog] = useState<null | { kind: 'expense'; expense: Expense | null }>(null);
  const [paying, setPaying] = useState<Expense | null>(null);
  const [opened, setOpened] = useState<number | null>(null);

  const items = useMemo(() => (query.data?.expenses ?? []).filter((item) => matchesCategoryFilter(item, category)), [query.data, category]);
  const summary = useMemo(() => payablesSummary(items, range.start, range.end), [items, range]);
  const visible = useMemo(() => items.filter((item) => inTab(item, tab, range.start, range.end)), [items, tab, range]);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: expenseKeys.all });
  const canPay = can('expenses', 'create') || can('expenses', 'edit');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-text-secondary">
          <div className="w-36">
            <DateField value={range.start} onChange={(value) => setRange((current) => ({ start: value, end: value > current.end ? value : current.end }))} />
          </div>
          <span className="text-text-muted">até</span>
          <div className="w-36">
            <DateField value={range.end} onChange={(value) => setRange((current) => ({ start: value < current.start ? value : current.start, end: value }))} />
          </div>
          <Select value={category} onChange={(event) => setCategory(event.target.value)} className={clsx('h-10 px-3 text-[14px] text-text-primary', GLASS_INPUT)} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {categoryOptions(customs).map(({ group, customs: items }) =>
              items.length ? (
                <optgroup key={group.value} label={group.label}>
                  <option value={`g:${group.value}`}>{group.label} (todas)</option>
                  {items.map((item) => (
                    <option key={item.id} value={`c:${item.id}`}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                <option key={group.value} value={`g:${group.value}`}>
                  {group.label}
                </option>
              )
            )}
          </Select>
        </div>
        {can('expenses', 'create') && (
          <Button variant="primary" onClick={() => setDialog({ kind: 'expense', expense: null })}>
            <Plus className="h-4 w-4" /> Lançar despesa
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard label="A vencer no período" {...summary.open} tone="text-text-primary" active={tab === 'open'} onClick={() => setTab('open')} />
        <SummaryCard label="Vencidas" {...summary.overdue} tone={summary.overdue.count ? 'text-danger' : 'text-text-primary'} active={tab === 'overdue'} onClick={() => setTab('overdue')} />
        <SummaryCard label="Pagas no período" {...summary.paid} tone="text-ok" active={tab === 'paid'} onClick={() => setTab('paid')} />
      </div>

      <section className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
        <div className="mb-3">
          <Tabs
            items={[
              { value: 'all', label: 'Todas' },
              { value: 'open', label: 'A vencer', count: summary.open.count },
              { value: 'overdue', label: 'Vencidas', count: summary.overdue.count },
              { value: 'paid', label: 'Pagas', count: summary.paid.count }
            ]}
            value={tab}
            onChange={(value) => setTab(value as PayablesTab)}
          />
        </div>
        {query.isPending ? (
          <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : query.error && !query.data ? (
          <EmptyState title="Não foi possível carregar as despesas" description={query.error instanceof Error ? query.error.message : undefined} action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>} />
        ) : visible.length === 0 ? (
          <EmptyState title="Nenhuma despesa aqui" description="Lançamentos, recorrências e pagamentos a parceiros aparecem nesta lista." />
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {visible.map((item) => {
              const partner = item.source === 'partner';
              const locked = partner || item.purchaseOrderId !== null;
              const tag = installmentTag(item.recurrenceSeq, item.recurrenceTotal);
              return (
                <li key={`${item.source}-${item.id}`} className="flex items-center gap-3 py-2.5">
                  <span className="w-12 shrink-0 text-[13px] tabular-nums text-text-muted">{item.dueDate.slice(8, 10)}/{item.dueDate.slice(5, 7)}</span>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => setOpened(item.id)}
                    className="min-w-0 flex-1 text-left disabled:cursor-default"
                  >
                    <span className="flex items-center gap-1.5 text-[14px] text-text-primary">
                      <span className="truncate">{item.description}</span>
                      {tag && <span className="shrink-0 text-[12px] text-text-muted">{tag}</span>}
                      {item.recurrenceId && !tag && <Repeat className="h-3 w-3 shrink-0 text-text-muted" aria-label="Recorrente" />}
                      {item.attachmentsCount > 0 && <Paperclip className="h-3 w-3 shrink-0 text-text-muted" aria-label="Com anexo" />}
                    </span>
                    <span className="block truncate text-[12px] text-text-muted">
                      {[
                        expenseCategoryName(item, customs),
                        partner ? 'pagamento a parceiro' : null,
                        item.purchaseOrderId ? `compra #${item.purchaseOrderId}` : null,
                        item.competenceMonth !== item.dueDate.slice(0, 7) ? `competência ${monthShort(item.competenceMonth)}` : null,
                        item.counterparty && !partner ? item.counterparty : null,
                        item.accountName
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                  <span className="shrink-0 text-right">
                    <span className="block text-[14px] font-medium tabular-nums text-text-primary">
                      {brl(item.status === 'paid' ? item.amount : remaining(item))}
                      {item.isEstimate && <span className="ml-1 text-[11px] font-normal text-warn">estimado</span>}
                    </span>
                    <span className={clsx('block text-[12px]', STATUS_TONE[item.status])}>
                      {item.status === 'paid'
                        ? `Paga ${item.lastPaidOn ? br(item.lastPaidOn) : ''}`
                        : item.paidAmount > 0
                          ? `${STATUS_LABELS[item.status]} · parcial`
                          : STATUS_LABELS[item.status]}
                    </span>
                  </span>
                  <span className="w-16 shrink-0 text-right">
                    {!locked && item.status !== 'paid' && canPay && (
                      <Button variant="secondary" size="sm" onClick={() => setPaying(item)}>
                        Pagar
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ExpenseDialog
        open={dialog?.kind === 'expense'}
        expense={dialog?.expense ?? null}
        accounts={accounts}
        today={today}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          refresh();
        }}
      />
      <PayDialog
        expense={paying}
        accounts={accounts}
        today={today}
        onClose={() => setPaying(null)}
        onSaved={() => {
          setPaying(null);
          refresh();
        }}
      />
      <ExpenseDrawer
        expenseId={opened}
        canPay={canPay}
        canEdit={can('expenses', 'edit')}
        canDelete={can('expenses', 'delete')}
        canAttach={canPay}
        onClose={() => setOpened(null)}
        onEdit={(expense) => {
          setOpened(null);
          setDialog({ kind: 'expense', expense });
        }}
        onPay={(expense) => {
          setOpened(null);
          setPaying(expense);
        }}
        onChanged={refresh}
      />
    </div>
  );
};

// ─── Recorrências ─────────────────────────────────────────────────────────────

const recurrenceSchedule = (item: Recurrence) => {
  const day = `dia ${item.dueDay}`;
  if (item.kind === 'installments' && item.installments) {
    return `${item.installments}x · ${day} · última em ${br(lastInstallmentDate(item.startMonth, item.installments, item.dueDay))}`;
  }
  const every = item.kind === 'periodic' ? (item.intervalMonths === 12 ? 'anual' : `a cada ${item.intervalMonths} meses`) : 'todo mês';
  return `${every} · ${day} · desde ${monthShort(item.startMonth)}${item.endMonth ? ` até ${monthShort(item.endMonth)}` : ''}`;
};

const Recurrences = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const customs = useExpenseCategories();
  const query = useQuery({ queryKey: expenseKeys.recurrences, queryFn: getRecurrences });
  const [dialog, setDialog] = useState<null | { recurrence: Recurrence | null }>(null);
  const [confirmEnd, setConfirmEnd] = useState<number | null>(null);
  const today = query.data?.today || localToday();
  const list = query.data?.recurrences ?? [];
  const refresh = () => void queryClient.invalidateQueries({ queryKey: expenseKeys.all });

  const end = async (id: number) => {
    try {
      const removed = await endRecurrence(id);
      toast.success(removed ? `Recorrência encerrada. ${removed} lançamento${removed !== 1 ? 's' : ''} futuro${removed !== 1 ? 's' : ''} removido${removed !== 1 ? 's' : ''}.` : 'Recorrência encerrada.');
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao encerrar.');
    } finally {
      setConfirmEnd(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-[13px] text-text-secondary">
          Despesas que se repetem geram os lançamentos sozinhas: 6 meses à frente, renovando todo mês. A parcelada gera todas as parcelas.
        </p>
        {can('expenses', 'create') && (
          <Button variant="primary" onClick={() => setDialog({ recurrence: null })}>
            <Plus className="h-4 w-4" /> Nova recorrência
          </Button>
        )}
      </div>
      <section className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
        {query.isPending ? (
          <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : list.length === 0 ? (
          <EmptyState title="Nenhuma recorrência" description="Cadastre aluguel, salários, assinaturas, licenças e compras parceladas." />
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {list.map((item) => (
              <li key={item.id} className={clsx('flex items-center gap-3 py-3', !item.isActive && 'opacity-55')}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[14px] text-text-primary">
                    <span className="truncate">{item.description}</span>
                    <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11.5px] text-text-secondary">{kindLabel(item.kind)}</span>
                    {!item.isActive && <span className="shrink-0 text-[12px] text-text-muted">encerrada</span>}
                  </span>
                  <span className="block truncate text-[12px] text-text-muted">
                    {[expenseCategoryName(item, customs), recurrenceSchedule(item), item.accountName].filter(Boolean).join(' · ')}
                  </span>
                  {item.isActive && (
                    <span className="block text-[12px] text-text-muted">
                      {item.openCount} em aberto · {item.paidCount} paga{item.paidCount !== 1 ? 's' : ''}
                      {item.nextDueDate && ` · próximo vencimento ${br(item.nextDueDate)}`}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right text-[14px] font-medium tabular-nums text-text-primary">
                  {brl(item.amount)}
                  {item.kind === 'variable' && <span className="block text-[11px] font-normal text-text-muted">estimado</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {item.isActive && can('expenses', 'edit') && (
                    <button
                      type="button"
                      onClick={() => setDialog({ recurrence: item })}
                      aria-label={`Editar ${item.description}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.06] hover:text-text-primary"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  {item.isActive &&
                    can('expenses', 'delete') &&
                    (confirmEnd === item.id ? (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmEnd(null)}>
                          Não
                        </Button>
                        <Button variant="danger" size="sm" onClick={() => void end(item.id)}>
                          Encerrar
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setConfirmEnd(item.id)}>
                        Encerrar
                      </Button>
                    ))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {list.some((item) => item.isActive) && (
          <p className="mt-3 text-[12px] text-text-muted">Encerrar remove os lançamentos futuros ainda não pagos. Os pagos e os vencidos em aberto ficam.</p>
        )}
      </section>
      <RecurrenceDialog
        open={dialog !== null}
        recurrence={dialog?.recurrence ?? null}
        accounts={query.data?.accounts ?? []}
        today={today}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          refresh();
        }}
      />
    </div>
  );
};

const ExpensesPage = () => {
  const { can } = useAccess();
  const [params, setParams] = useSearchParams();
  const tab = params.get('aba') === 'recorrencias' ? 'recurrences' : 'payables';
  return (
    <div className="space-y-6">
      <PageHeader
        title="Despesas"
        description="Contas a pagar, pagamentos, anexos e despesas recorrentes"
        action={
          can('expense_categories', 'view') ? (
            <Link to="/settings/expense-categories" className="text-[13px] font-medium text-primary hover:underline">
              Gerenciar categorias
            </Link>
          ) : undefined
        }
      />
      <Tabs
        items={[
          { value: 'payables', label: 'Contas a pagar' },
          { value: 'recurrences', label: 'Recorrências' }
        ]}
        value={tab}
        onChange={(value) => setParams(value === 'recurrences' ? { aba: 'recorrencias' } : {}, { replace: true })}
      />
      {tab === 'payables' ? <Payables /> : <Recurrences />}
    </div>
  );
};

export default ExpensesPage;
