import { useEffect, useMemo, useState, type FormEvent } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeftRight, FileUp, Search, Undo2 } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ModalShell from '@/components/ui/ModalShell';
import MoneyInput from '@/components/ui/MoneyInput';
import SearchInput from '@/components/ui/SearchInput';
import Tabs from '@/components/ui/Tabs';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_DIVIDER, GLASS_INPUT, MODAL_BG } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { getAccounts, saveAccount, type FinanceAccount } from '@/services/finance-accounts.service';
import {
  applyLines,
  getLineOptions,
  getReconciliation,
  importStatement,
  undoLine,
  type BankLine,
  type LineStatus,
  type ReconciliationAccount
} from '@/services/finance-statement.service';
import { Field, Footer } from './AccountDialogs';
import {
  ACTION_LABELS,
  actionsFor,
  decisionProblem,
  fromSuggestion,
  IN_CATEGORIES,
  lineWhen,
  OUT_CATEGORIES,
  toApplyItem,
  withAction,
  type Decision,
  type LineAction
} from './reconciliation';
import Select from '@/components/ui/Select';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.split('-').reverse().join('/');
const shortDay = (iso: string) => lineWhen(iso, false).slice(0, 5);
const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const selectCls = clsx('h-9 min-w-0 px-2.5 text-[13px] text-text-primary', GLASS_INPUT);

const keys = {
  all: ['finance'] as const,
  reconciliation: (accountId: number | null, status: LineStatus) => ['finance', 'reconciliation', accountId, status] as const
};

/** Importa um ou mais arquivos para uma conta. */
const ImportDialog = ({ open, accounts, onClose, onDone }: { open: boolean; accounts: ReconciliationAccount[]; onClose: () => void; onDone: () => void }) => {
  const [accountId, setAccountId] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAccountId(0);
    setFiles([]);
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!accountId) return toast.error('Escolha a conta do extrato.');
    if (!files.length) return toast.error('Escolha o arquivo do extrato.');
    setBusy(true);
    let added = 0;
    let total = 0;
    try {
      for (const file of files) {
        const result = await importStatement(accountId, file);
        added += result.added;
        total += result.total;
      }
      toast.success(added ? `${added} lançamentos novos para conferir${total > added ? ` (${total - added} já estavam importados)` : ''}.` : 'Nada novo: esses lançamentos já estavam importados.');
      onDone();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível importar.');
      if (added) onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title="Importar extrato" onClose={onClose} panelClassName={MODAL_BG}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <Field label="Conta">
          <Select value={accountId} onChange={(event) => setAccountId(Number(event.target.value))} className={clsx('h-10 w-full px-3 text-[14px] text-text-primary', GLASS_INPUT)}>
            <option value={0}>Escolha a conta</option>
            {accounts
              .filter((account) => account.isActive)
              .map((account) => (
                <option key={account.accountId} value={account.accountId}>
                  {account.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Arquivos" hint="OFX do banco (InfinitePay e outros) ou CSV do extrato do Mercado Pago. Pode mandar vários de uma vez.">
          <input
            type="file"
            multiple
            accept=".ofx,.csv,.txt"
            onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
            className="block w-full text-[13px] text-text-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-white/[0.08] file:px-3 file:py-2 file:text-[13px] file:text-text-primary"
          />
        </Field>
        <p className="text-[12.5px] text-text-muted">Nada é lançado agora: as linhas ficam para conferir. Períodos repetidos não duplicam.</p>
        <Footer onCancel={onClose} busy={busy} submitLabel="Importar" />
      </form>
    </ModalShell>
  );
};

/** Abertura da conta no início do extrato, para o histórico importado entrar no saldo. */
const OpeningDialog = ({
  account,
  summary,
  onClose,
  onDone
}: {
  account: FinanceAccount | null;
  summary: ReconciliationAccount | null;
  onClose: () => void;
  onDone: () => void;
}) => {
  const [date, setDate] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!summary) return;
    setDate(summary.bankOpeningDay && summary.bankOpeningDay <= (summary.firstDay ?? summary.bankOpeningDay) ? summary.bankOpeningDay : summary.firstDay ?? '');
    setBalance(summary.bankOpeningBalance);
  }, [summary]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!account) return;
    if (!date) return toast.error('Escolha a data de abertura.');
    if (balance === null) return toast.error('Informe o saldo no início desse dia.');
    setBusy(true);
    try {
      await saveAccount({ ...account, openingDate: date, openingBalance: balance });
      toast.success(`Abertura de ${account.name} ajustada.`);
      onDone();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={Boolean(account && summary)} title={`Abertura de ${account?.name ?? ''}`} onClose={onClose} panelClassName={MODAL_BG}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        <p className="text-[13px] text-text-secondary">
          Hoje a conta abre em {account ? br(account.openingDate) : ''} com {account ? brl(account.openingBalance) : ''}. Lançamentos antes da abertura não entram no saldo.
          {summary?.bankOpeningBalance === null ? ' Este extrato não traz o saldo: confira no app do banco o saldo no início do dia.' : ' O saldo abaixo veio do próprio extrato.'}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Abre em">
            <DateField value={date} onChange={setDate} />
          </Field>
          <Field label="Saldo no início do dia">
            <MoneyInput value={balance} onChange={setBalance} allowNegative />
          </Field>
        </div>
        <Footer onCancel={onClose} busy={busy} submitLabel="Ajustar abertura" />
      </form>
    </ModalShell>
  );
};

type Picked = Partial<Pick<Decision, 'paymentId' | 'transactionId' | 'expenseId' | 'counterpartLineId'>> & { label: string };

/** Busca outra venda, movimentação, despesa ou a outra ponta da transferência. */
const OptionsDialog = ({
  line,
  action,
  accountName,
  onClose,
  onPick
}: {
  line: BankLine | null;
  action: LineAction;
  accountName: (id: number) => string;
  onClose: () => void;
  onPick: (picked: Picked) => void;
}) => {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    setQuery('');
    setSearch('');
  }, [line?.id]);
  const options = useQuery({
    queryKey: ['finance', 'statement-options', line?.id, search],
    queryFn: () => getLineOptions(line!.id, search || null),
    enabled: Boolean(line)
  });
  const data = options.data;
  const item = (key: string | number, title: string, detail: string, picked: Picked) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => onPick(picked)}
        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-white/[0.06]"
      >
        <span className="min-w-0">
          <span className="block truncate text-[14px] text-text-primary">{title}</span>
          <span className="block truncate text-[12.5px] text-text-muted">{detail}</span>
        </span>
      </button>
    </li>
  );

  return (
    <ModalShell open={Boolean(line)} title={ACTION_LABELS[action]} onClose={onClose} panelClassName={MODAL_BG}>
      {line && (
        <div className="space-y-3">
          <p className="text-[13px] text-text-secondary">
            {lineWhen(line.postedAt, line.hasTime)} · {brl(line.amount)} · {line.description}
          </p>
          {action === 'sale' && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setSearch(query.trim());
              }}
              className="flex gap-2"
            >
              <SearchInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nº do pedido ou nome do cliente" />
              <Button type="submit" variant="secondary">
                <Search className="h-4 w-4" /> Buscar
              </Button>
            </form>
          )}
          {options.isPending ? (
            <div className="h-24 animate-pulse rounded-xl bg-white/[0.04]" />
          ) : (
            <ul className="max-h-[50vh] space-y-0.5 overflow-y-auto">
              {action === 'sale' &&
                data?.sales.map((sale) =>
                  item(sale.paymentId, `Venda #${sale.saleOrderId} · ${brl(sale.total)}`, `${sale.clientName ?? 'Sem cliente'} · ${shortDay(sale.at)}`, {
                    paymentId: sale.paymentId,
                    label: `#${sale.saleOrderId} · ${sale.clientName ?? 'sem cliente'}`
                  })
                )}
              {action === 'existing' &&
                data?.transactions.map((tx) => item(tx.id, tx.label, `${shortDay(tx.occurredAt)} · ${brl(tx.amount)}`, { transactionId: tx.id, label: tx.label }))}
              {action === 'expense' &&
                data?.expenses.map((expense) =>
                  item(expense.id, expense.description, `Falta ${brl(expense.remaining)} · vence ${br(expense.dueDate)}${expense.counterparty ? ` · ${expense.counterparty}` : ''}`, {
                    expenseId: expense.id,
                    label: expense.description
                  })
                )}
              {action === 'transfer' &&
                data?.lines.map((other) =>
                  item(other.id, `${accountName(other.accountId)} · ${brl(other.amount)}`, `${shortDay(other.postedAt)} · ${other.description}`, {
                    counterpartLineId: other.id,
                    label: `${accountName(other.accountId)} · ${shortDay(other.postedAt)}`
                  })
                )}
              {!((action === 'sale' && data?.sales.length) || (action === 'existing' && data?.transactions.length) || (action === 'expense' && data?.expenses.length) || (action === 'transfer' && data?.lines.length)) && (
                <li className="px-3 py-6 text-center text-[13px] text-text-muted">
                  {action === 'sale' ? 'Nenhuma venda paga sem entrada no caixa encontrada.' : action === 'transfer' ? 'Nenhuma linha pendente com esse valor em outra conta.' : 'Nada encontrado com esse valor.'}
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </ModalShell>
  );
};

/** Texto do que está escolhido para a linha (venda, movimentação, despesa, outra ponta). */
const pickedLabel = (line: BankLine, decision: Decision, linesById: Map<number, BankLine>, accountName: (id: number) => string, labels: Map<number, string>) => {
  const custom = labels.get(line.id);
  const suggestion = line.suggestion;
  switch (decision.action) {
    case 'sale': {
      const sale = suggestion?.sales.find((item) => item.paymentId === decision.paymentId);
      return sale ? `#${sale.saleOrderId} · ${sale.clientName ?? 'sem cliente'} · ${shortDay(sale.at)}` : custom ?? null;
    }
    case 'existing': {
      const tx = suggestion?.transactions.find((item) => item.id === decision.transactionId);
      return tx ? `${tx.label} · ${shortDay(tx.occurredAt)}` : custom ?? null;
    }
    case 'expense': {
      const expense = suggestion?.expenses.find((item) => item.id === decision.expenseId);
      return expense ? `${expense.description} · vence ${br(expense.dueDate)}` : custom ?? null;
    }
    case 'transfer': {
      const other = decision.counterpartLineId ? linesById.get(decision.counterpartLineId) : null;
      if (other) return `${line.amount < 0 ? 'para' : 'de'} ${accountName(other.accountId)} · ${shortDay(other.postedAt)}`;
      return custom ?? (decision.counterpartLineId ? 'Linha de outra conta' : null);
    }
    default:
      return null;
  }
};

const LineRow = ({
  line,
  decision,
  showAccount,
  accountName,
  picked,
  error,
  disabled,
  onChange,
  onChoose
}: {
  line: BankLine;
  decision: Decision;
  showAccount: boolean;
  accountName: string;
  picked: string | null;
  error: string | null;
  disabled: boolean;
  onChange: (decision: Decision) => void;
  onChoose: () => void;
}) => {
  const problem = decisionProblem(decision);
  const needsPick = ['sale', 'existing', 'expense', 'transfer'].includes(decision.action);
  const categories = line.amount > 0 ? IN_CATEGORIES : OUT_CATEGORIES;
  const choices = decision.category && !categories.includes(decision.category) ? [decision.category, ...categories] : categories;
  return (
    <li className={clsx('grid gap-x-3 gap-y-2 px-3 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-4', GLASS_DIVIDER)}>
      <input
        type="checkbox"
        checked={decision.selected}
        disabled={disabled}
        onChange={(event) => onChange({ ...decision, selected: event.target.checked })}
        aria-label="Lançar esta linha"
        className="mt-1 h-4 w-4 accent-primary max-sm:hidden"
      />
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <label className="flex min-w-0 items-start gap-2">
            <input
              type="checkbox"
              checked={decision.selected}
              disabled={disabled}
              onChange={(event) => onChange({ ...decision, selected: event.target.checked })}
              aria-label="Lançar esta linha"
              className="mt-1 h-4 w-4 shrink-0 accent-primary sm:hidden"
            />
            <span className="min-w-0">
              <span className="block truncate text-[14px] text-text-primary">{line.description}</span>
              <span className="block truncate text-[12.5px] text-text-muted">
                {lineWhen(line.postedAt, line.hasTime)}
                {line.memo ? ` · ${line.memo}` : ''}
                {showAccount ? ` · ${accountName}` : ''}
              </span>
            </span>
          </label>
          <span className={clsx('shrink-0 text-[14px] font-semibold tabular-nums sm:hidden', line.amount < 0 ? 'text-danger' : 'text-success')}>{brl(line.amount)}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select
            value={decision.action}
            disabled={disabled}
            onChange={(event) => onChange(withAction(decision, event.target.value as LineAction, line.amount))}
            aria-label="O que é esta linha"
            className={clsx(selectCls, 'w-full sm:w-auto')}
          >
            {actionsFor(line.amount).map((action) => (
              <option key={action} value={action}>
                {ACTION_LABELS[action]}
              </option>
            ))}
          </Select>
          {decision.action === 'other' && (
            <Select
              value={decision.category ?? ''}
              disabled={disabled}
              onChange={(event) => onChange({ ...decision, category: event.target.value })}
              aria-label="Categoria"
              className={clsx(selectCls, 'w-full sm:w-auto')}
            >
              {choices.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>
          )}
          {needsPick && (
            <button
              type="button"
              disabled={disabled}
              onClick={onChoose}
              className={clsx('inline-flex h-9 min-w-0 max-w-full items-center gap-1.5 truncate rounded-xl px-3 text-[13px]', picked ? 'bg-white/[0.06] text-text-primary hover:bg-white/[0.1]' : 'bg-warn/10 text-warn hover:bg-warn/15')}
            >
              {decision.action === 'transfer' && <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{picked ?? problem ?? 'Escolher'}</span>
            </button>
          )}
        </div>
        {line.suggestion?.reason && <p className="mt-1.5 text-[12px] text-text-muted">{line.suggestion.reason}</p>}
        {error && <p className="mt-1.5 text-[12.5px] text-danger">{error}</p>}
      </div>
      <span className={clsx('text-right text-[14px] font-semibold tabular-nums max-sm:hidden', line.amount < 0 ? 'text-danger' : 'text-success')}>{brl(line.amount)}</span>
    </li>
  );
};

const ACTION_DONE: Record<string, string> = {
  existing: 'Ligada ao que já estava no HUB',
  sale: 'Venda',
  transfer: 'Transferência entre contas',
  external_transfer: 'Transferência de/para outro banco',
  withdrawal: 'Retirada de sócio',
  expense: 'Pagamento de despesa',
  other: 'Lançada'
};

/** Importação de extrato e conferência com o HUB (RN-14, RN-15). */
const ReconciliationPage = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const canCreate = can('accounts', 'create');
  const [status, setStatus] = useState<LineStatus>('pending');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [openingFor, setOpeningFor] = useState<number | null>(null);
  const [choosing, setChoosing] = useState<number | null>(null);
  const [decisions, setDecisions] = useState<Map<number, Decision>>(new Map());
  const [labels, setLabels] = useState<Map<number, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Map<number, string>>(new Map());

  const query = useQuery({ queryKey: keys.reconciliation(accountId, status), queryFn: () => getReconciliation({ accountId, status }), placeholderData: keepPreviousData });
  const accountsQuery = useQuery({ queryKey: ['finance', 'accounts', 'today'], queryFn: () => getAccounts() });
  const summaries = query.data?.accounts ?? [];
  const lines = useMemo(() => (query.data?.lines ?? []).filter((line) => line.status === status), [query.data, status]);
  const linesById = useMemo(() => new Map(lines.map((line) => [line.id, line])), [lines]);
  const accountName = (id: number) => summaries.find((item) => item.accountId === id)?.name ?? 'Conta';

  // Sugestões viram a escolha inicial; o que a pessoa já mexeu fica.
  useEffect(() => {
    if (status !== 'pending') return;
    setDecisions((current) => {
      const next = new Map<number, Decision>();
      for (const line of lines) next.set(line.id, current.get(line.id) ?? fromSuggestion(line.suggestion, line.amount));
      return next;
    });
  }, [lines, status]);

  const visible = useMemo(() => {
    const text = fold(search.trim());
    if (!text) return lines;
    return lines.filter((line) => fold(`${line.description} ${line.memo ?? ''} ${line.amount.toFixed(2)} ${line.resultLabel ?? ''}`).includes(text));
  }, [lines, search]);

  const decisionOf = (line: BankLine) => decisions.get(line.id) ?? fromSuggestion(line.suggestion, line.amount);

  /** Mexer numa transferência mexe nas duas pontas. */
  const update = (line: BankLine, decision: Decision) => {
    setErrors((current) => {
      const next = new Map(current);
      next.delete(line.id);
      return next;
    });
    setDecisions((current) => {
      const next = new Map(current);
      const before = current.get(line.id);
      next.set(line.id, decision);
      const partner = (d: Decision | undefined) => (d?.action === 'transfer' ? d.counterpartLineId : null);
      const oldPartner = partner(before);
      if (oldPartner && oldPartner !== partner(decision) && next.get(oldPartner)?.counterpartLineId === line.id) {
        next.set(oldPartner, { ...next.get(oldPartner)!, selected: false, counterpartLineId: null });
      }
      const newPartner = partner(decision);
      if (newPartner && next.has(newPartner)) {
        next.set(newPartner, { ...next.get(newPartner)!, action: 'transfer', counterpartLineId: line.id, selected: decision.selected });
      }
      return next;
    });
  };

  const selected = visible.filter((line) => decisionOf(line).selected);
  const notReady = selected.filter((line) => decisionProblem(decisionOf(line)));

  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.all });

  const apply = async () => {
    if (!selected.length) return;
    if (notReady.length) return toast.error(`${notReady.length} linha(s) marcada(s) sem a escolha completa.`);
    setBusy(true);
    try {
      const result = await applyLines(selected.map((line) => toApplyItem(line.id, decisionOf(line))));
      setErrors(new Map(result.failed.map((item) => [item.lineId, item.message])));
      if (result.applied) toast.success(`${result.applied} linha(s) conferida(s).`);
      if (result.failed.length) toast.error(`${result.failed.length} linha(s) não foram lançadas: veja a mensagem em cada uma.`);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível lançar.');
    } finally {
      setBusy(false);
    }
  };

  const undo = async (line: BankLine) => {
    try {
      await undoLine(line.id);
      toast.success(line.action === 'transfer' ? 'Transferência desfeita: as duas linhas voltaram para conferir.' : 'A linha voltou para conferir.');
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível desfazer.');
    }
  };

  const setAll = (value: boolean) =>
    setDecisions((current) => {
      const next = new Map(current);
      for (const line of visible) next.set(line.id, { ...decisionOf(line), selected: value });
      return next;
    });

  const choosingLine = choosing ? linesById.get(choosing) ?? null : null;
  const openingSummary = openingFor ? summaries.find((item) => item.accountId === openingFor) ?? null : null;
  const openingAccount = openingFor ? accountsQuery.data?.accounts.find((item) => item.id === openingFor) ?? null : null;
  const withLines = summaries.filter((item) => item.pending + item.posted + item.ignored > 0);
  const counts = summaries
    .filter((item) => accountId === null || item.accountId === accountId)
    .reduce((sum, item) => ({ pending: sum.pending + item.pending, posted: sum.posted + item.posted, ignored: sum.ignored + item.ignored }), { pending: 0, posted: 0, ignored: 0 });

  return (
    <div className="space-y-6 pb-24">
      <PageHeader
        title="Conciliação"
        description="Extrato do banco conferido com o HUB"
        action={
          canCreate ? (
            <Button variant="primary" onClick={() => setImportOpen(true)}>
              <FileUp className="h-4 w-4" /> Importar extrato
            </Button>
          ) : undefined
        }
      />

      {withLines.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {withLines.map((item) => {
            const hubBalance = accountsQuery.data?.accounts.find((account) => account.id === item.accountId)?.balance ?? null;
            const startsBefore = item.firstDay !== null && item.firstDay < item.openingDate;
            return (
              <div key={item.accountId} className={clsx('p-4', GLASS_CARD)}>
                <span className="block text-[15px] font-semibold text-text-primary">{item.name}</span>
                <span className="mt-0.5 block text-[12.5px] text-text-muted">
                  Extrato de {item.firstDay ? br(item.firstDay) : '—'} a {item.lastDay ? br(item.lastDay) : '—'}
                </span>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                  <span className={item.pending ? 'text-warn' : 'text-text-secondary'}>{item.pending} para conferir</span>
                  <span className="text-text-secondary">{item.posted} lançadas</span>
                  {item.ignored > 0 && <span className="text-text-muted">{item.ignored} ignoradas</span>}
                </div>
                {item.bankBalance !== null && item.bankBalanceDay && (
                  <p className="mt-2 text-[12.5px] text-text-secondary">
                    Saldo no banco em {br(item.bankBalanceDay)}: <span className="tabular-nums text-text-primary">{brl(item.bankBalance)}</span>
                    {hubBalance !== null && (
                      <>
                        {' '}
                        · no HUB hoje: <span className="tabular-nums text-text-primary">{brl(hubBalance)}</span>
                      </>
                    )}
                  </p>
                )}
                {startsBefore && (
                  <div className="mt-3 rounded-lg bg-warn/10 px-3 py-2 text-[12.5px] text-warn">
                    <span className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        O extrato começa em {br(item.firstDay!)}, antes da abertura da conta ({br(item.openingDate)}): o que for lançado antes disso não entra no saldo.
                      </span>
                    </span>
                    {can('accounts', 'edit') && (
                      <button type="button" onClick={() => setOpeningFor(item.accountId)} className="mt-1.5 font-medium underline underline-offset-2">
                        Ajustar abertura
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={status}
          onChange={(value) => setStatus(value as LineStatus)}
          items={[
            { value: 'pending', label: 'Para conferir', count: counts.pending },
            { value: 'posted', label: 'Lançadas', count: counts.posted },
            { value: 'ignored', label: 'Ignoradas', count: counts.ignored }
          ]}
        />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select
            value={accountId ?? ''}
            onChange={(event) => setAccountId(event.target.value ? Number(event.target.value) : null)}
            className={clsx('h-10 px-3 text-[14px] text-text-primary', GLASS_INPUT)}
            aria-label="Conta"
          >
            <option value="">Todas as contas</option>
            {withLines.map((item) => (
              <option key={item.accountId} value={item.accountId}>
                {item.name}
              </option>
            ))}
          </Select>
          <SearchInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar descrição ou valor" />
        </div>
      </div>

      {query.isPending && !query.data ? (
        <div className={clsx('h-64 animate-pulse', GLASS_CARD)} />
      ) : query.isError ? (
        <EmptyState
          title="Não foi possível carregar"
          description={query.error instanceof Error ? query.error.message : undefined}
          action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>}
        />
      ) : !visible.length ? (
        <EmptyState
          title={status === 'pending' ? (summaries.some((item) => item.pending + item.posted + item.ignored) ? 'Tudo conferido' : 'Nenhum extrato importado') : 'Nada por aqui'}
          description={status === 'pending' && !withLines.length ? 'Importe o OFX ou o CSV do banco para conferir com o HUB.' : undefined}
          action={status === 'pending' && canCreate && !withLines.length ? <Button onClick={() => setImportOpen(true)}>Importar extrato</Button> : undefined}
        />
      ) : status === 'pending' ? (
        <section className={clsx('overflow-hidden', GLASS_CARD)}>
          <div className={clsx('flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 text-[13px] sm:px-4', GLASS_DIVIDER)}>
            <span className="text-text-secondary">
              {visible.length} linhas · {selected.length} marcadas
            </span>
            <span className="flex gap-3">
              <button type="button" className="text-primary hover:underline" onClick={() => setAll(true)}>
                Marcar todas
              </button>
              <button type="button" className="text-text-secondary hover:underline" onClick={() => setAll(false)}>
                Desmarcar
              </button>
            </span>
          </div>
          <ul className={clsx('divide-y', GLASS_DIVIDER)}>
            {visible.map((line) => {
              const decision = decisionOf(line);
              return (
                <LineRow
                    key={line.id}
                    line={line}
                    decision={decision}
                    showAccount={accountId === null}
                    accountName={accountName(line.accountId)}
                    picked={pickedLabel(line, decision, linesById, accountName, labels)}
                    error={errors.get(line.id) ?? null}
                    disabled={busy || !canCreate}
                    onChange={(next) => update(line, next)}
                    onChoose={() => setChoosing(line.id)}
                  />
              );
            })}
          </ul>
        </section>
      ) : (
        <section className={clsx('overflow-hidden', GLASS_CARD)}>
          <ul className={clsx('divide-y', GLASS_DIVIDER)}>
            {visible.map((line) => (
              <li key={line.id} className="flex items-start justify-between gap-3 px-3 py-3 sm:px-4">
                <div className="min-w-0">
                  <span className="block truncate text-[14px] text-text-primary">{line.description}</span>
                  <span className="block truncate text-[12.5px] text-text-muted">
                    {lineWhen(line.postedAt, line.hasTime)}
                    {accountId === null ? ` · ${accountName(line.accountId)}` : ''}
                    {line.decidedByEmail ? ` · ${line.decidedByEmail}` : ''}
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] text-text-secondary">
                    {line.status === 'ignored'
                      ? 'Ignorada'
                      : line.action === 'transfer'
                        ? line.resultLabel ?? 'Transferência entre contas'
                        : `${ACTION_DONE[line.action ?? 'other'] ?? 'Lançada'}${line.saleOrderId ? ` #${line.saleOrderId}` : ''}${line.resultLabel && line.action !== 'sale' ? ` · ${line.resultLabel}` : ''}${
                          line.resultCategory && ['other', 'external_transfer', 'withdrawal'].includes(line.action ?? '') ? ` (${line.resultCategory})` : ''
                        }`}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className={clsx('text-[14px] font-semibold tabular-nums', line.amount < 0 ? 'text-danger' : 'text-success')}>{brl(line.amount)}</span>
                  {can('accounts', 'delete') && (
                    <button
                      type="button"
                      onClick={() => void undo(line)}
                      aria-label="Desfazer"
                      title="Desfazer: a linha volta para conferir"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.06] hover:text-text-primary"
                    >
                      <Undo2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {status === 'pending' && canCreate && visible.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-30 flex justify-center px-4 md:bottom-6 md:left-auto md:right-8 md:justify-end">
          <Button variant="primary" onClick={() => void apply()} disabled={busy || !selected.length} className="shadow-elevated">
            {busy ? 'Lançando…' : `Lançar ${selected.length} marcada${selected.length === 1 ? '' : 's'}`}
          </Button>
        </div>
      )}

      <ImportDialog open={importOpen} accounts={summaries} onClose={() => setImportOpen(false)} onDone={() => void refresh()} />
      <OpeningDialog account={openingAccount} summary={openingSummary} onClose={() => setOpeningFor(null)} onDone={() => void refresh()} />
      <OptionsDialog
        line={choosingLine}
        action={choosingLine ? decisionOf(choosingLine).action : 'sale'}
        accountName={accountName}
        onClose={() => setChoosing(null)}
        onPick={(picked) => {
          if (!choosingLine) return;
          const { label, ...ids } = picked;
          setLabels((current) => new Map(current).set(choosingLine.id, label));
          update(choosingLine, { ...decisionOf(choosingLine), ...ids, selected: true });
          setChoosing(null);
        }}
      />
    </div>
  );
};

export default ReconciliationPage;
