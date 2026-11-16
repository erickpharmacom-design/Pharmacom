import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeftRight, Percent, Pencil, Plus, Star, Trash2, Wallet } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_CARD_SELECTED, GLASS_DIVIDER, GLASS_INPUT } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { deleteTransaction, getAccounts, getStatement, type FinanceAccount } from '@/services/finance-accounts.service';
import { AccountDialog, FeesDialog, MovementDialog, TransferDialog } from './AccountDialogs';
import { isManual, lineTitle, periodTotals, runningBalances } from './statement';
import Select from '@/components/ui/Select';

const financeKeys = {
  all: ['finance'] as const,
  accounts: (date: string) => ['finance', 'accounts', date] as const,
  statement: (accountId: number | null, start: string, end: string) => ['finance', 'statement', accountId, start, end] as const
};

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.split('-').reverse().join('/');
const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const monthStart = (iso: string) => `${iso.slice(0, 8)}01`;

const AccountCard = ({
  account,
  selected,
  canEdit,
  onSelect,
  onEdit
}: {
  account: FinanceAccount;
  selected: boolean;
  canEdit: boolean;
  onSelect: () => void;
  onEdit: () => void;
}) => (
  <div className={clsx('relative p-4', selected ? GLASS_CARD_SELECTED : GLASS_CARD)}>
    <button type="button" onClick={onSelect} className="block w-full text-left" aria-pressed={selected}>
      <span className="flex items-center gap-1.5 text-[13px] text-text-secondary">
        {account.isCentral && <Star className="h-3.5 w-3.5 fill-warn text-warn" aria-label="Caixa central" />}
        {account.isCentral ? 'Caixa central' : 'Recebimento'}
      </span>
      <span className="mt-0.5 block truncate pr-8 text-[15px] font-semibold text-text-primary">{account.name}</span>
      <span className={clsx('mt-2 block text-[22px] font-semibold tabular-nums', (account.balance ?? 0) < 0 ? 'text-danger' : 'text-text-primary')}>
        {account.balance === null ? '—' : brl(account.balance)}
      </span>
      <span className="mt-1 block text-[12px] text-text-muted">
        {account.balance === null
          ? `Abre em ${br(account.openingDate)}`
          : account.lastMovement
            ? `Última movimentação ${br(account.lastMovement)}`
            : `Saldo inicial ${brl(account.openingBalance)} em ${br(account.openingDate)}`}
      </span>
    </button>
    {canEdit && (
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Editar ${account.name}`}
        className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.06] hover:text-text-primary"
      >
        <Pencil className="h-4 w-4" />
      </button>
    )}
  </div>
);

const AccountsPage = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const [date, setDate] = useState<string | null>(null);
  const accountsQuery = useQuery({
    queryKey: financeKeys.accounts(date ?? 'today'),
    queryFn: () => getAccounts(date ?? undefined),
    placeholderData: keepPreviousData
  });
  const overview = accountsQuery.data;
  const today = overview?.today ?? new Date().toISOString().slice(0, 10);
  const day = date ?? today;

  const [selected, setSelected] = useState<number | null>(null);
  const [range, setRange] = useState<{ start: string; end: string } | null>(null);
  const start = range?.start ?? monthStart(today);
  const end = range?.end ?? today;
  const statementQuery = useQuery({
    queryKey: financeKeys.statement(selected, start, end),
    queryFn: () => getStatement({ accountId: selected, startDate: start, endDate: end }),
    enabled: Boolean(overview),
    placeholderData: keepPreviousData
  });

  const [dialog, setDialog] = useState<null | { kind: 'account'; account: FinanceAccount | null } | { kind: 'movement' } | { kind: 'transfer' }>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [feesOpen, setFeesOpen] = useState(false);

  const active = useMemo(() => (overview?.accounts ?? []).filter((item) => item.isActive), [overview]);
  const inactive = useMemo(() => (overview?.accounts ?? []).filter((item) => !item.isActive), [overview]);
  const lines = statementQuery.data?.transactions ?? [];
  const balances = useMemo(() => runningBalances(statementQuery.data?.balanceBefore ?? null, lines), [statementQuery.data, lines]);
  const totals = useMemo(() => periodTotals(lines, selected === null), [lines, selected]);
  const selectedAccount = overview?.accounts.find((item) => item.id === selected) ?? null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: financeKeys.all });
  const closeAndRefresh = () => {
    setDialog(null);
    void refresh();
  };

  const remove = async (id: number) => {
    try {
      await deleteTransaction(id);
      toast.success('Movimentação removida.');
      void refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao remover.');
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contas"
        description="Saldos, movimentações e transferências entre contas"
        action={
          <div className="flex flex-wrap gap-2">
            {can('goals', 'edit') && (
              <Button variant="ghost" onClick={() => setFeesOpen(true)}>
                <Percent className="h-4 w-4" /> Taxas
              </Button>
            )}
            {can('accounts', 'create') && (
              <>
                <Button variant="secondary" onClick={() => setDialog({ kind: 'transfer' })} disabled={active.length < 2}>
                  <ArrowLeftRight className="h-4 w-4" /> Transferir
                </Button>
                <Button variant="primary" onClick={() => setDialog({ kind: 'movement' })} disabled={!active.length}>
                  <Plus className="h-4 w-4" /> Lançar movimentação
                </Button>
              </>
            )}
          </div>
        }
      />

      {accountsQuery.isPending ? (
        <div className={clsx('h-40 animate-pulse', GLASS_CARD)} />
      ) : !overview ? (
        <EmptyState
          title="Não foi possível carregar as contas"
          description={accountsQuery.error instanceof Error ? accountsQuery.error.message : undefined}
          action={<Button onClick={() => void accountsQuery.refetch()}>Tentar de novo</Button>}
        />
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[13px] text-text-secondary">
                <span>Saldo em</span>
                <div className="w-40">
                  <DateField value={day} onChange={(value) => setDate(value === today ? null : value)} max={today} />
                </div>
                {date && (
                  <button type="button" className="text-primary hover:underline" onClick={() => setDate(null)}>
                    Hoje
                  </button>
                )}
              </div>
              {can('accounts', 'create') && (
                <button
                  type="button"
                  onClick={() => setDialog({ kind: 'account', account: null })}
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" /> Nova conta
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className={clsx('p-4', GLASS_CARD)}>
                <span className="flex items-center gap-1.5 text-[13px] text-text-secondary">
                  <Wallet className="h-3.5 w-3.5" /> Total nas contas
                </span>
                <span className="mt-0.5 block text-[15px] font-semibold text-text-primary">{date ? `Em ${br(date)}` : 'Hoje'}</span>
                <span className={clsx('mt-2 block text-[22px] font-semibold tabular-nums', overview.total < 0 ? 'text-danger' : 'text-primary')}>
                  {brl(overview.total)}
                </span>
                <span className="mt-1 block text-[12px] text-text-muted">Soma das {active.length} contas ativas</span>
              </div>
              {active.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  selected={selected === account.id}
                  canEdit={can('accounts', 'edit')}
                  onSelect={() => setSelected((current) => (current === account.id ? null : account.id))}
                  onEdit={() => setDialog({ kind: 'account', account })}
                />
              ))}
            </div>
            {inactive.length > 0 && can('accounts', 'edit') && (
              <p className="text-[12.5px] text-text-muted">
                Desativadas:{' '}
                {inactive.map((account, index) => (
                  <span key={account.id}>
                    {index > 0 && ', '}
                    <button type="button" className="text-text-secondary underline-offset-2 hover:underline" onClick={() => setDialog({ kind: 'account', account })}>
                      {account.name}
                    </button>
                  </span>
                ))}
              </p>
            )}
          </section>

          <section className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold text-text-primary">Extrato {selectedAccount ? `· ${selectedAccount.name}` : '· todas as contas'}</h2>
                <p className="mt-0.5 text-[13px] tabular-nums text-text-secondary">
                  Entradas <span className="text-ok">{brl(totals.in)}</span> · Saídas <span className="text-danger">{brl(totals.out)}</span>
                  {selected === null && ' · transferências entre contas não somam'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={selected ?? ''}
                  onChange={(event) => setSelected(event.target.value ? Number(event.target.value) : null)}
                  className={clsx('h-10 px-3 text-[14px] text-text-primary', GLASS_INPUT)}
                  aria-label="Conta"
                >
                  <option value="">Todas as contas</option>
                  {(overview.accounts ?? []).map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </Select>
                <div className="w-36">
                  <DateField value={start} onChange={(value) => setRange({ start: value, end: value > end ? value : end })} max={today} />
                </div>
                <span className="text-[13px] text-text-muted">até</span>
                <div className="w-36">
                  <DateField value={end} onChange={(value) => setRange({ start: value < start ? value : start, end: value })} max={today} />
                </div>
              </div>
            </div>

            {statementQuery.isPending ? (
              <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
            ) : lines.length === 0 ? (
              <EmptyState title="Nenhuma movimentação no período" description="Lançamentos, transferências e pagamentos a parceiros aparecem aqui." />
            ) : (
              <>
                {selected !== null && statementQuery.data?.balanceBefore != null && (
                  <p className="mb-2 text-[12.5px] tabular-nums text-text-muted">
                    {selectedAccount && selectedAccount.openingDate > start
                      ? `Saldo inicial na abertura (${br(selectedAccount.openingDate)}): `
                      : `Saldo em ${br(start)} (início do dia): `}
                    {brl(statementQuery.data.balanceBefore)}
                  </p>
                )}
                <ul className="divide-y divide-white/[0.06]">
                  {lines.map((line, index) => {
                    const balance = balances[index];
                    const removable = isManual(line) && can('accounts', 'delete');
                    return (
                      <li key={line.id} className="flex items-start gap-3 py-2.5">
                        <span className="w-12 shrink-0 pt-0.5 text-[13px] tabular-nums text-text-muted">{shortDate(line.date)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] text-text-primary">{lineTitle(line)}</span>
                          <span className="block truncate text-[12px] text-text-muted">
                            {[selected === null ? line.accountName : null, line.description, line.userEmail].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className={clsx('block text-[14px] font-medium tabular-nums', line.type === 'in' ? 'text-ok' : 'text-danger')}>
                            {line.type === 'in' ? '+' : '−'}
                            {brl(line.amount)}
                          </span>
                          {balance !== null && <span className="block text-[12px] tabular-nums text-text-muted">{brl(balance)}</span>}
                        </span>
                        {removable ? (
                          confirmDelete === line.id ? (
                            <span className="flex shrink-0 items-center gap-1">
                              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(null)}>
                                Não
                              </Button>
                              <Button variant="danger" size="sm" onClick={() => void remove(line.id)}>
                                {line.transferId ? 'Remover as 2' : 'Remover'}
                              </Button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(line.id)}
                              aria-label="Remover movimentação"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )
                        ) : (
                          <span className="w-8 shrink-0" />
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className={clsx('mt-3 border-t pt-3 text-[12px] text-text-muted', GLASS_DIVIDER)}>
                  Remover uma transferência remove as duas pontas. Pagamentos a parceiros se desfazem no cadastro do parceiro; despesas, na tela de Despesas; recebimentos de fiado, em Contas a receber. Vendas entram sozinhas.
                </p>
              </>
            )}
          </section>
        </>
      )}

      <AccountDialog
        open={dialog?.kind === 'account'}
        account={dialog?.kind === 'account' ? dialog.account : null}
        today={today}
        onClose={() => setDialog(null)}
        onSaved={closeAndRefresh}
      />
      <MovementDialog
        open={dialog?.kind === 'movement'}
        accounts={active}
        defaultAccountId={selected}
        today={today}
        onClose={() => setDialog(null)}
        onSaved={closeAndRefresh}
      />
      <FeesDialog open={feesOpen} accounts={overview?.accounts ?? []} onClose={() => setFeesOpen(false)} />
      <TransferDialog open={dialog?.kind === 'transfer'} accounts={active} today={today} onClose={() => setDialog(null)} onSaved={closeAndRefresh} />
    </div>
  );
};

export default AccountsPage;
