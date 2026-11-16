import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Download, Paperclip, Trash2, Undo2 } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/ui/MoneyInput';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import {
  deleteAttachment,
  deleteExpense,
  downloadAttachment,
  getExpense,
  getExpenseCategories,
  MAX_ATTACHMENT_MB,
  payExpense,
  saveExpense,
  saveRecurrence,
  undoExpensePayment,
  uploadAttachment,
  type Expense,
  type ExpenseAttachment,
  type ExpensePayment,
  type PaymentAccount,
  type Recurrence
} from '@/services/expenses.service';
import { Field, Footer, inputCls, useSubmit } from './AccountDialogs';
import {
  addMonths,
  CATEGORIES,
  categoryLabel,
  categoryOptions,
  choiceValue,
  expenseCategoryName,
  installmentTag,
  KIND_OPTIONS,
  lastInstallmentDate,
  monthShort,
  parseChoice,
  remaining,
  STATUS_LABELS,
  type CustomCategory,
  type ExpenseCategory,
  type RecurrenceKind
} from './expenses';
import Select from '@/components/ui/Select';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.split('-').reverse().join('/');
const ACCEPT = 'application/pdf,image/*,.xml,text/xml,application/xml';

/** "‹ nov/2026 ›": mês sem depender do input type=month (o Safari não tem). */
export const MonthField = ({ value, onChange, min, max }: { value: string; onChange: (month: string) => void; min?: string; max?: string }) => (
  <div className={clsx('flex h-10 items-center justify-between gap-1 px-1', inputCls)}>
    <button
      type="button"
      aria-label="Mês anterior"
      disabled={Boolean(min && value <= min)}
      onClick={() => onChange(addMonths(value, -1))}
      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-white/[0.06] disabled:opacity-30"
    >
      <ChevronLeft className="h-4 w-4" />
    </button>
    <span className="text-[14px] tabular-nums text-text-primary">{monthShort(value)}</span>
    <button
      type="button"
      aria-label="Próximo mês"
      disabled={Boolean(max && value >= max)}
      onClick={() => onChange(addMonths(value, 1))}
      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-white/[0.06] disabled:opacity-30"
    >
      <ChevronRight className="h-4 w-4" />
    </button>
  </div>
);

const Segmented = <T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) => (
  <div className="grid gap-1 rounded-xl bg-white/[0.04] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="radiogroup">
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        role="radio"
        aria-checked={value === option.value}
        onClick={() => onChange(option.value)}
        className={clsx(
          'h-9 rounded-lg px-2 text-[13.5px] font-medium transition-colors',
          value === option.value ? 'bg-white/[0.09] text-text-primary' : 'text-text-secondary hover:text-text-primary'
        )}
      >
        {option.label}
      </button>
    ))}
  </div>
);

/** Categorias cadastradas em Parâmetros (mesma consulta da lista de despesas e da tela de cadastro). */
export const useExpenseCategories = () => {
  const query = useQuery({ queryKey: ['finance', 'expense-categories'], queryFn: getExpenseCategories, staleTime: 60_000 });
  return query.data ?? [];
};

export interface CategoryChoice {
  category: ExpenseCategory;
  subcategoryId: number | null;
}

/** Cada grupo (Marketing, Operacional…) e, abaixo dele, as categorias cadastradas. */
const CategorySelect = ({ value, customs, onChange }: { value: CategoryChoice; customs: CustomCategory[]; onChange: (value: CategoryChoice) => void }) => (
  <Select value={choiceValue(value.category, value.subcategoryId)} onChange={(event) => onChange(parseChoice(event.target.value, customs))} className={inputCls}>
    {categoryOptions(customs, value.subcategoryId).map(({ group, customs: items }) =>
      items.length ? (
        <optgroup key={group.value} label={group.label}>
          <option value={`g:${group.value}`}>{group.label} (geral)</option>
          {items.map((item) => (
            <option key={item.id} value={`c:${item.id}`}>
              {item.name}
              {item.isActive ? '' : ' (desativada)'}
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
);

const AccountSelect = ({
  value,
  accounts,
  onChange,
  emptyLabel
}: {
  value: number | null;
  accounts: PaymentAccount[];
  onChange: (value: number | null) => void;
  emptyLabel?: string;
}) => (
  <Select value={value ?? ''} onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)} className={inputCls}>
    {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
    {accounts
      .filter((item) => item.isActive || item.id === value)
      .map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}
        </option>
      ))}
  </Select>
);

const CostFields = ({
  category,
  costType,
  acquisition,
  onCostType,
  onAcquisition
}: {
  category: ExpenseCategory;
  costType: 'fixed' | 'variable';
  acquisition: boolean;
  onCostType: (value: 'fixed' | 'variable') => void;
  onAcquisition: (value: boolean) => void;
}) => (
  <div className="space-y-3">
    <Field label="Tipo de custo" hint="Base da margem de contribuição e do ponto de equilíbrio.">
      <Segmented
        value={costType}
        onChange={onCostType}
        options={[
          { value: 'fixed', label: 'Fixa' },
          { value: 'variable', label: 'Variável' }
        ]}
      />
    </Field>
    {category === 'marketing' && (
      <label className="flex items-start gap-2.5 text-[14px] text-text-primary">
        <input type="checkbox" checked={acquisition} onChange={() => onAcquisition(!acquisition)} className="mt-0.5 h-4 w-4 accent-primary" />
        <span>
          Custo de aquisição de clientes
          <span className="block text-[12px] text-text-muted">Entra no CAC e no MER (anúncios, parceiros).</span>
        </span>
      </label>
    )}
  </div>
);

const pickFiles = (input: HTMLInputElement | null) => Array.from(input?.files ?? []);

const uploadAll = async (expenseId: number, files: File[]) => {
  const failed: string[] = [];
  for (const file of files) {
    try {
      await uploadAttachment(expenseId, file);
    } catch (error) {
      failed.push(error instanceof Error ? error.message : file.name);
    }
  }
  if (failed.length) toast.error(failed.join(' · '));
};

// ─── Despesa (lançar / editar) ────────────────────────────────────────────────

export const ExpenseDialog = ({
  open,
  expense,
  accounts,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  /** null = nova. */
  expense: Expense | null;
  accounts: PaymentAccount[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const customs = useExpenseCategories();
  const [description, setDescription] = useState('');
  const [choice, setChoice] = useState<CategoryChoice>({ category: 'administrative', subcategoryId: null });
  const category = choice.category;
  const [amount, setAmount] = useState<number | null>(null);
  const [competence, setCompetence] = useState(today.slice(0, 7));
  const [dueDate, setDueDate] = useState(today);
  const [counterparty, setCounterparty] = useState('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [costType, setCostType] = useState<'fixed' | 'variable'>('variable');
  const [acquisition, setAcquisition] = useState(false);
  const [notes, setNotes] = useState('');
  const [paidNow, setPaidNow] = useState(false);
  const [paidOn, setPaidOn] = useState(today);
  const [files, setFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setDescription(expense?.description ?? '');
    setChoice({ category: expense?.category ?? 'administrative', subcategoryId: expense?.subcategoryId ?? null });
    setAmount(expense?.amount ?? null);
    setCompetence(expense?.competenceMonth ?? today.slice(0, 7));
    setDueDate(expense?.dueDate ?? today);
    setCounterparty(expense?.counterparty ?? '');
    setAccountId(expense?.accountId ?? accounts.find((item) => item.isCentral && item.isActive)?.id ?? null);
    setCostType(expense?.costType ?? 'variable');
    setAcquisition(expense?.isAcquisitionCost ?? false);
    setNotes(expense?.notes ?? '');
    setPaidNow(false);
    setPaidOn(today);
    setFiles([]);
  }, [open, expense, accounts, today]);

  // Vencimento muda junto a competência enquanto ninguém mexeu no mês à mão.
  const changeDueDate = (value: string) => {
    setDueDate(value);
    if (!expense) setCompetence(value.slice(0, 7));
  };

  const payAccount = accounts.find((item) => item.id === accountId);
  const { busy, submit } = useSubmit(
    async () => {
      if (!amount || amount <= 0) throw new Error('Informe o valor.');
      if (paidNow && !accountId) throw new Error('Escolha a conta do pagamento.');
      const id = await saveExpense(
        {
          id: expense?.id,
          description: description.trim(),
          category,
          subcategoryId: choice.subcategoryId,
          amount,
          competenceMonth: competence,
          dueDate,
          counterparty: counterparty.trim() || null,
          accountId,
          costType,
          isAcquisitionCost: category === 'marketing' && acquisition,
          notes: notes.trim() || null
        },
        !expense && paidNow && accountId ? { accountId, date: paidOn } : null
      );
      if (files.length) await uploadAll(id, files);
    },
    expense ? 'Despesa atualizada.' : paidNow ? 'Despesa lançada e paga.' : 'Despesa lançada.',
    onSaved
  );
  const categoryHint = CATEGORIES.find((item) => item.value === category)?.hint;

  return (
    <ModalShell open={open} title={expense ? 'Editar despesa' : 'Lançar despesa'} onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(640px,94vw)]')}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        {expense?.recurrenceId && (
          <p className="rounded-lg bg-white/[0.04] px-3 py-2 text-[12.5px] text-text-secondary">
            Esta despesa veio de uma recorrência. Editar aqui muda só este mês; a recorrência não mexe mais nela.
          </p>
        )}
        <Field label="Descrição">
          <input required maxLength={120} value={description} onChange={(event) => setDescription(event.target.value)} className={inputCls} autoFocus placeholder="Ex.: Energia, DAS de outubro, Google Ads" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Categoria" hint={categoryHint}>
            <CategorySelect value={choice} customs={customs} onChange={setChoice} />
          </Field>
          <Field label="Valor" hint={category === 'taxes' ? 'Lance o valor real da guia do mês.' : undefined}>
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Vencimento">
            <DateField value={dueDate} onChange={changeDueDate} />
          </Field>
          <Field label="Competência" hint="Mês da DRE em que a despesa conta.">
            <MonthField value={competence} onChange={setCompetence} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Fornecedor ou contraparte (opcional)">
            <input maxLength={120} value={counterparty} onChange={(event) => setCounterparty(event.target.value)} className={inputCls} />
          </Field>
          <Field label="Conta de pagamento">
            <AccountSelect value={accountId} accounts={accounts} onChange={setAccountId} emptyLabel="Definir no pagamento" />
          </Field>
        </div>
        <CostFields category={category} costType={costType} acquisition={acquisition} onCostType={setCostType} onAcquisition={setAcquisition} />
        <Field label="Observação">
          <input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} className={inputCls} />
        </Field>

        <div className="space-y-2">
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={() => {
              setFiles((current) => [...current, ...pickFiles(fileInput.current)]);
              if (fileInput.current) fileInput.current.value = '';
            }}
          />
          <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
            <Paperclip className="h-3.5 w-3.5" /> Anexar nota ou comprovante
          </button>
          {files.length > 0 && (
            <ul className="space-y-1">
              {files.map((file, index) => (
                <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 text-[13px] text-text-secondary">
                  <span className="truncate">{file.name}</span>
                  <button type="button" onClick={() => setFiles((current) => current.filter((_, i) => i !== index))} className="text-text-muted hover:text-danger" aria-label={`Tirar ${file.name}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[12px] text-text-muted">PDF, imagem ou XML, até {MAX_ATTACHMENT_MB} MB cada.</p>
        </div>

        {!expense && (
          <div className={clsx('space-y-3 p-3', GLASS_CARD)}>
            <label className="flex items-center gap-2.5 text-[14px] text-text-primary">
              <input type="checkbox" checked={paidNow} onChange={() => setPaidNow((value) => !value)} className="h-4 w-4 accent-primary" />
              Já foi paga (gera a saída na conta)
            </label>
            {paidNow && (
              <Field label="Data do pagamento" hint={payAccount ? `Sai de ${payAccount.name}, valor todo.` : 'Escolha a conta de pagamento acima.'}>
                <DateField value={paidOn} onChange={setPaidOn} min={payAccount?.openingDate} max={today} />
              </Field>
            )}
          </div>
        )}
        <Footer onCancel={onClose} busy={busy} submitLabel={expense ? 'Salvar' : 'Lançar'} />
      </form>
    </ModalShell>
  );
};

// ─── Pagar ────────────────────────────────────────────────────────────────────

export const PayDialog = ({
  expense,
  accounts,
  today,
  onClose,
  onSaved
}: {
  expense: Expense | null;
  accounts: PaymentAccount[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const customs = useExpenseCategories();
  const left = expense ? remaining(expense) : 0;
  const [accountId, setAccountId] = useState<number | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);

  useEffect(() => {
    if (!expense) return;
    const planned = accounts.find((item) => item.id === expense.accountId && item.isActive);
    setAccountId(planned?.id ?? accounts.find((item) => item.isCentral && item.isActive)?.id ?? accounts.find((item) => item.isActive)?.id ?? null);
    setAmount(remaining(expense));
    setDate(today);
  }, [expense, accounts, today]);

  const account = accounts.find((item) => item.id === accountId);
  const { busy, submit } = useSubmit(
    async () => {
      if (!expense || !accountId) throw new Error('Escolha a conta.');
      if (!amount || amount <= 0) throw new Error('Informe o valor.');
      await payExpense({ expenseId: expense.id, accountId, amount, date });
    },
    amount !== null && amount < left ? 'Pagamento parcial registrado.' : 'Despesa paga.',
    onSaved
  );

  return (
    <ModalShell open={Boolean(expense)} title="Pagar despesa" onClose={onClose} panelClassName={MODAL_BG}>
      {expense && (
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className={clsx('p-3', GLASS_CARD)}>
            <span className="block text-[14px] font-medium text-text-primary">{expense.description}</span>
            <span className="block text-[12.5px] text-text-muted">
              {expenseCategoryName(expense, customs)} · vence {br(expense.dueDate)} · {brl(expense.amount)}
              {expense.paidAmount > 0 && ` · já pago ${brl(expense.paidAmount)}`}
            </span>
          </div>
          <Field label="Conta" hint={account ? `Aberta em ${br(account.openingDate)}` : undefined}>
            <AccountSelect value={accountId} accounts={accounts.filter((item) => item.isActive)} onChange={setAccountId} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Valor pago" hint={`Falta ${brl(left)}. Parcial é permitido.`}>
              <MoneyInput value={amount} onChange={setAmount} autoFocus />
            </Field>
            <Field label="Data">
              <DateField value={date} onChange={setDate} min={account?.openingDate} max={today} />
            </Field>
          </div>
          {expense.isEstimate && (
            <p className="rounded-lg bg-warn/10 px-3 py-2 text-[12.5px] text-warn">
              Valor estimado. Se a conta veio diferente, edite o valor da despesa antes de pagar.
            </p>
          )}
          <Footer onCancel={onClose} busy={busy} submitLabel="Pagar" />
        </form>
      )}
    </ModalShell>
  );
};

// ─── Detalhe (pagamentos e anexos) ────────────────────────────────────────────

export const ExpenseDrawer = ({
  expenseId,
  canPay,
  canEdit,
  canDelete,
  canAttach,
  onClose,
  onEdit,
  onPay,
  onChanged
}: {
  expenseId: number | null;
  canPay: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canAttach: boolean;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
  onPay: (expense: Expense) => void;
  onChanged: () => void;
}) => {
  const customs = useExpenseCategories();
  const [detail, setDetail] = useState<null | { expense: Expense; payments: ExpensePayment[]; attachments: ExpenseAttachment[] }>(null);
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState<null | 'delete' | { undo: number } | { attachment: number }>(null);
  const [working, setWorking] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = async (id: number) => {
    setLoading(true);
    try {
      setDetail(await getExpense(id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao carregar a despesa.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDetail(null);
    setConfirm(null);
    if (expenseId) void load(expenseId);
  }, [expenseId]);

  const run = async (action: () => Promise<void>, success: string, close = false) => {
    setWorking(true);
    try {
      await action();
      toast.success(success);
      onChanged();
      if (close) onClose();
      else if (expenseId) await load(expenseId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível concluir.');
    } finally {
      setWorking(false);
      setConfirm(null);
    }
  };

  const expense = detail?.expense;
  return (
    <SideDrawer open={expenseId !== null} onClose={onClose} title="Despesa" panelClassName="w-[min(480px,100vw)]">
      {loading && !detail ? (
        <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : expense ? (
        <div className="space-y-5">
          <div>
            <span className="block text-[17px] font-semibold text-text-primary">{expense.description}</span>
            <span className="mt-0.5 block text-[13px] text-text-secondary">
              {expenseCategoryName(expense, customs)}
              {expense.isAcquisitionCost && ' · custo de aquisição'} · {expense.costType === 'fixed' ? 'fixa' : 'variável'}
              {expense.recurrenceKind && ` · ${KIND_OPTIONS.find((item) => item.value === expense.recurrenceKind)?.label.toLowerCase()}`}
              {installmentTag(expense.recurrenceSeq, expense.recurrenceTotal) && ` ${installmentTag(expense.recurrenceSeq, expense.recurrenceTotal)}`}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            {[
              ['Valor', `${brl(expense.amount)}${expense.isEstimate ? ' (estimado)' : ''}`],
              ['Situação', STATUS_LABELS[expense.status]],
              ['Vencimento', br(expense.dueDate)],
              ['Competência', monthShort(expense.competenceMonth)],
              ['Pago', brl(expense.paidAmount)],
              ['Falta', brl(remaining(expense))],
              ['Contraparte', expense.counterparty ?? '—'],
              ['Conta prevista', expense.accountName ?? '—']
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-muted">{label}</dt>
                <dd className="tabular-nums text-text-primary">{value}</dd>
              </div>
            ))}
          </dl>
          {expense.notes && <p className="text-[13px] text-text-secondary">{expense.notes}</p>}
          {expense.createdByEmail && <p className="text-[12px] text-text-muted">Lançada por {expense.createdByEmail}</p>}

          <div className="flex flex-wrap gap-2">
            {canPay && expense.status !== 'paid' && (
              <Button variant="primary" size="sm" onClick={() => onPay(expense)}>
                Pagar
              </Button>
            )}
            {canEdit && (
              <Button variant="secondary" size="sm" onClick={() => onEdit(expense)}>
                Editar
              </Button>
            )}
            {canDelete && detail.payments.length === 0 && (
              confirm === 'delete' ? (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
                    Não
                  </Button>
                  <Button variant="danger" size="sm" disabled={working} onClick={() => void run(() => deleteExpense(expense.id), 'Despesa removida.', true)}>
                    Remover despesa
                  </Button>
                </>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setConfirm('delete')}>
                  <Trash2 className="h-3.5 w-3.5" /> Remover
                </Button>
              )
            )}
          </div>

          <section className={clsx('border-t pt-4', GLASS_DIVIDER)}>
            <h3 className="mb-2 text-[14px] font-semibold text-text-primary">Pagamentos</h3>
            {detail.payments.length === 0 ? (
              <p className="text-[13px] text-text-muted">Nenhum pagamento ainda.</p>
            ) : (
              <ul className="space-y-2">
                {detail.payments.map((payment) => (
                  <li key={payment.transactionId} className="flex items-center gap-2 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="block tabular-nums text-text-primary">
                        {br(payment.date)} · {brl(payment.amount)}
                      </span>
                      <span className="block truncate text-[12px] text-text-muted">{[payment.accountName, payment.userEmail].filter(Boolean).join(' · ')}</span>
                    </span>
                    {canDelete &&
                      (confirm && typeof confirm === 'object' && 'undo' in confirm && confirm.undo === payment.transactionId ? (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
                            Não
                          </Button>
                          <Button variant="danger" size="sm" disabled={working} onClick={() => void run(() => undoExpensePayment(payment.transactionId), 'Pagamento desfeito.')}>
                            Desfazer
                          </Button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirm({ undo: payment.transactionId })}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger"
                          aria-label="Desfazer pagamento"
                        >
                          <Undo2 className="h-4 w-4" />
                        </button>
                      ))}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={clsx('border-t pt-4', GLASS_DIVIDER)}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-text-primary">Anexos</h3>
              {canAttach && (
                <>
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    accept={ACCEPT}
                    className="hidden"
                    onChange={() => {
                      const files = pickFiles(fileInput.current);
                      if (fileInput.current) fileInput.current.value = '';
                      if (files.length) void run(() => uploadAll(expense.id, files), files.length > 1 ? 'Anexos enviados.' : 'Anexo enviado.');
                    }}
                  />
                  <button type="button" disabled={working} onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
                    <Paperclip className="h-3.5 w-3.5" /> Anexar
                  </button>
                </>
              )}
            </div>
            {detail.attachments.length === 0 ? (
              <p className="text-[13px] text-text-muted">Nenhum anexo.</p>
            ) : (
              <ul className="space-y-1.5">
                {detail.attachments.map((file) => (
                  <li key={file.id} className="flex items-center gap-2 text-[13px]">
                    <button type="button" onClick={() => void downloadAttachment(file.id).catch((error: Error) => toast.error(error.message))} className="flex min-w-0 flex-1 items-center gap-2 text-left text-text-primary hover:text-primary">
                      <Download className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{file.fileName}</span>
                      <span className="shrink-0 text-[12px] text-text-muted">{Math.max(1, Math.round(file.sizeBytes / 1024))} KB</span>
                    </button>
                    {canDelete &&
                      (confirm && typeof confirm === 'object' && 'attachment' in confirm && confirm.attachment === file.id ? (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
                            Não
                          </Button>
                          <Button variant="danger" size="sm" disabled={working} onClick={() => void run(() => deleteAttachment(file.id), 'Anexo removido.')}>
                            Remover
                          </Button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirm({ attachment: file.id })}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger"
                          aria-label={`Remover ${file.fileName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ))}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </SideDrawer>
  );
};

// ─── Recorrência ──────────────────────────────────────────────────────────────

export const RecurrenceDialog = ({
  open,
  recurrence,
  accounts,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  /** null = nova. */
  recurrence: Recurrence | null;
  accounts: PaymentAccount[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const currentMonth = today.slice(0, 7);
  const [kind, setKind] = useState<RecurrenceKind>('monthly');
  const customs = useExpenseCategories();
  const [description, setDescription] = useState('');
  const [choice, setChoice] = useState<CategoryChoice>({ category: 'administrative', subcategoryId: null });
  const category = choice.category;
  const [amount, setAmount] = useState<number | null>(null);
  const [dueDay, setDueDay] = useState(10);
  const [intervalMonths, setIntervalMonths] = useState(12);
  const [startMonth, setStartMonth] = useState(currentMonth);
  const [installments, setInstallments] = useState(12);
  const [hasEnd, setHasEnd] = useState(false);
  const [endMonth, setEndMonth] = useState(addMonths(currentMonth, 11));
  const [counterparty, setCounterparty] = useState('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [costType, setCostType] = useState<'fixed' | 'variable'>('fixed');
  const [acquisition, setAcquisition] = useState(false);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    setKind(recurrence?.kind ?? 'monthly');
    setDescription(recurrence?.description ?? '');
    setChoice({ category: recurrence?.category ?? 'administrative', subcategoryId: recurrence?.subcategoryId ?? null });
    setAmount(recurrence?.amount ?? null);
    setDueDay(recurrence?.dueDay ?? 10);
    setIntervalMonths(recurrence?.kind === 'periodic' ? recurrence.intervalMonths : 12);
    setStartMonth(recurrence?.startMonth ?? currentMonth);
    setInstallments(recurrence?.installments ?? 12);
    setHasEnd(Boolean(recurrence?.endMonth));
    setEndMonth(recurrence?.endMonth ?? addMonths(recurrence?.startMonth ?? currentMonth, 11));
    setCounterparty(recurrence?.counterparty ?? '');
    setAccountId(recurrence?.accountId ?? accounts.find((item) => item.isCentral && item.isActive)?.id ?? null);
    setCostType(recurrence?.costType ?? 'fixed');
    setAcquisition(recurrence?.isAcquisitionCost ?? false);
    setNotes(recurrence?.notes ?? '');
  }, [open, recurrence, accounts, currentMonth]);

  const editing = Boolean(recurrence);
  const { busy, submit } = useSubmit(
    async () => {
      if (!amount || amount <= 0) throw new Error('Informe o valor.');
      await saveRecurrence({
        id: recurrence?.id,
        description: description.trim(),
        category,
        subcategoryId: choice.subcategoryId,
        kind,
        amount,
        dueDay,
        intervalMonths: kind === 'periodic' ? intervalMonths : 1,
        startMonth,
        installments: kind === 'installments' ? installments : null,
        endMonth: kind !== 'installments' && hasEnd ? endMonth : null,
        counterparty: counterparty.trim() || null,
        accountId,
        costType,
        isAcquisitionCost: category === 'marketing' && acquisition,
        notes: notes.trim() || null
      });
    },
    editing ? 'Recorrência atualizada. Os lançamentos futuros sem pagamento foram ajustados.' : 'Recorrência criada.',
    onSaved
  );

  return (
    <ModalShell open={open} title={editing ? 'Editar recorrência' : 'Nova recorrência'} onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(640px,94vw)]')}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <Field label="Formato" hint={KIND_OPTIONS.find((item) => item.value === kind)?.hint}>
          {editing ? (
            <div className={clsx('flex h-10 items-center px-3 text-[14px] text-text-secondary', inputCls)}>
              {KIND_OPTIONS.find((item) => item.value === kind)?.label} · início {monthShort(startMonth)}
              {kind === 'periodic' && ` · a cada ${intervalMonths} meses`}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1 sm:grid-cols-4" role="radiogroup">
              {KIND_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={kind === option.value}
                  onClick={() => {
                    setKind(option.value);
                    if (option.value === 'variable') setCostType('variable');
                  }}
                  className={clsx(
                    'h-9 rounded-lg px-2 text-[13px] font-medium transition-colors',
                    kind === option.value ? 'bg-white/[0.09] text-text-primary' : 'text-text-secondary hover:text-text-primary'
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </Field>
        <Field label="Descrição">
          <input required maxLength={120} value={description} onChange={(event) => setDescription(event.target.value)} className={inputCls} placeholder="Ex.: Aluguel, Energia, Licença do sistema" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Categoria">
            <CategorySelect value={choice} customs={customs} onChange={setChoice} />
          </Field>
          <Field label={kind === 'variable' ? 'Valor estimado' : kind === 'installments' ? 'Valor da parcela' : 'Valor'}>
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Dia do vencimento" hint="Em mês mais curto, cai no último dia.">
            <input type="number" min={1} max={31} required value={dueDay} onChange={(event) => setDueDay(Math.min(31, Math.max(1, Number(event.target.value) || 1)))} className={inputCls} />
          </Field>
          <Field label={kind === 'installments' ? 'Primeira parcela' : 'Primeiro mês'}>
            {editing ? (
              <div className={clsx('flex h-10 items-center px-3 text-[14px] text-text-secondary', inputCls)}>{monthShort(startMonth)}</div>
            ) : (
              <MonthField value={startMonth} onChange={setStartMonth} />
            )}
          </Field>
        </div>
        {kind === 'periodic' && !editing && (
          <Field label="Repete a cada (meses)" hint="12 = anual.">
            <input type="number" min={1} max={60} required value={intervalMonths} onChange={(event) => setIntervalMonths(Math.min(60, Math.max(1, Number(event.target.value) || 1)))} className={inputCls} />
          </Field>
        )}
        {kind === 'installments' ? (
          <Field label="Número de parcelas" hint={`Última parcela em ${br(lastInstallmentDate(startMonth, installments, dueDay))}.`}>
            <input type="number" min={2} max={120} required value={installments} onChange={(event) => setInstallments(Math.min(120, Math.max(2, Number(event.target.value) || 2)))} className={inputCls} />
          </Field>
        ) : (
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-[14px] text-text-primary">
              <input type="checkbox" checked={hasEnd} onChange={() => setHasEnd((value) => !value)} className="h-4 w-4 accent-primary" />
              Tem data para acabar
            </label>
            {hasEnd && (
              <Field label="Último mês">
                <MonthField value={endMonth} onChange={setEndMonth} min={startMonth} />
              </Field>
            )}
            {!hasEnd && <p className="text-[12px] text-text-muted">Gera os lançamentos dos próximos 6 meses e renova sozinha.</p>}
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Fornecedor ou contraparte (opcional)">
            <input maxLength={120} value={counterparty} onChange={(event) => setCounterparty(event.target.value)} className={inputCls} />
          </Field>
          <Field label="Conta de pagamento">
            <AccountSelect value={accountId} accounts={accounts} onChange={setAccountId} emptyLabel="Definir no pagamento" />
          </Field>
        </div>
        <CostFields category={category} costType={costType} acquisition={acquisition} onCostType={setCostType} onAcquisition={setAcquisition} />
        <Field label="Observação">
          <input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} className={inputCls} />
        </Field>
        {editing && (
          <p className="rounded-lg bg-white/[0.04] px-3 py-2 text-[12.5px] text-text-secondary">
            A mudança vale para os lançamentos de hoje em diante que ainda não foram pagos. Os pagos ficam como estão.
          </p>
        )}
        <Footer onCancel={onClose} busy={busy} submitLabel={editing ? 'Salvar' : 'Criar recorrência'} />
      </form>
    </ModalShell>
  );
};
