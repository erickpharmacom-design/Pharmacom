import { FormEvent, ReactNode, useEffect, useState } from 'react';
import clsx from 'clsx';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/ui/MoneyInput';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_INPUT, MODAL_BG } from '@/styles/glass';
import {
  ACCOUNT_TYPE_LABELS,
  createMovement,
  createTransfer,
  saveAccount,
  type AccountType,
  type FinanceAccount
} from '@/services/finance-accounts.service';
import { IN_CATEGORIES, OUT_CATEGORIES } from './statement';
import { getSalePaymentOptions, savePaymentFees } from '@/services/receivables.service';
import type { FeeRow } from './salePayment';
import Select from '@/components/ui/Select';

export const inputCls = clsx('h-10 w-full px-3 text-[14px] text-text-primary placeholder:text-text-muted', GLASS_INPUT);

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block">
    <span className="mb-1.5 block text-[13px] font-medium text-text-secondary">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[12px] text-text-muted">{hint}</span>}
  </label>
);

export const Footer = ({ onCancel, busy, submitLabel }: { onCancel: () => void; busy: boolean; submitLabel: string }) => (
  <div className="flex justify-end gap-2 pt-2">
    <Button variant="ghost" onClick={onCancel} disabled={busy}>
      Cancelar
    </Button>
    <Button variant="primary" type="submit" disabled={busy}>
      {busy ? 'Salvando…' : submitLabel}
    </Button>
  </div>
);

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.split('-').reverse().join('/');

export const useSubmit = (action: () => Promise<void>, success: string, onDone: () => void) => {
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await action();
      toast.success(success);
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, submit };
};

// ─── Conta ────────────────────────────────────────────────────────────────────

export const AccountDialog = ({
  open,
  account,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  /** null = nova conta. */
  account: FinanceAccount | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('wallet');
  const [central, setCentral] = useState(false);
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [opening, setOpening] = useState<number | null>(0);
  const [openingDate, setOpeningDate] = useState(today);

  useEffect(() => {
    if (!open) return;
    setName(account?.name ?? '');
    setType(account?.accountType ?? 'wallet');
    setCentral(account?.isCentral ?? false);
    setActive(account?.isActive ?? true);
    setNotes(account?.notes ?? '');
    setOpening(account?.openingBalance ?? 0);
    setOpeningDate(account?.openingDate ?? today);
  }, [open, account, today]);

  const changedOpening = account && (opening !== account.openingBalance || openingDate !== account.openingDate);
  const { busy, submit } = useSubmit(
    () =>
      saveAccount({
        id: account?.id,
        name: name.trim(),
        accountType: type,
        isCentral: central,
        isActive: active,
        notes: notes.trim() || null,
        openingBalance: opening ?? 0,
        openingDate
      }),
    account ? 'Conta atualizada.' : 'Conta criada.',
    onSaved
  );

  return (
    <ModalShell open={open} title={account ? `Editar ${account.name}` : 'Nova conta'} onClose={onClose} panelClassName={MODAL_BG}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <Field label="Nome">
          <input required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} className={inputCls} autoFocus />
        </Field>
        <Field label="Tipo">
          <Select value={type} onChange={(event) => setType(event.target.value as AccountType)} className={inputCls}>
            {(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).map((key) => (
              <option key={key} value={key}>
                {ACCOUNT_TYPE_LABELS[key]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Saldo inicial" hint="Saldo no início do dia de abertura.">
            <MoneyInput value={opening} onChange={setOpening} allowNegative />
          </Field>
          <Field label="Data de abertura" hint="Movimentações contam a partir deste dia.">
            <DateField value={openingDate} onChange={setOpeningDate} max={today} />
          </Field>
        </div>
        {changedOpening && (
          <p className="rounded-lg bg-warn/10 px-3 py-2 text-[12.5px] text-warn">
            Mudar o saldo inicial ou a data muda o saldo da conta em todas as datas. Fica registrado na auditoria.
          </p>
        )}
        <Field label="Observação">
          <input maxLength={300} value={notes} onChange={(event) => setNotes(event.target.value)} className={inputCls} />
        </Field>
        <div className="space-y-2">
          <label className="flex items-center gap-2.5 text-[14px] text-text-primary">
            <input type="checkbox" checked={central} onChange={() => setCentral((value) => !value)} className="h-4 w-4 accent-primary" />
            Caixa central (para onde vão as transferências)
          </label>
          {account && (
            <label className="flex items-center gap-2.5 text-[14px] text-text-primary">
              <input type="checkbox" checked={!active} onChange={() => setActive((value) => !value)} className="h-4 w-4 accent-primary" />
              Desativar conta (não recebe novas movimentações; o histórico fica)
            </label>
          )}
        </div>
        <Footer onCancel={onClose} busy={busy} submitLabel={account ? 'Salvar' : 'Criar conta'} />
      </form>
    </ModalShell>
  );
};

// ─── Movimentação ─────────────────────────────────────────────────────────────

export const MovementDialog = ({
  open,
  accounts,
  defaultAccountId,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  accounts: FinanceAccount[];
  defaultAccountId: number | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [accountId, setAccountId] = useState<number>(0);
  const [type, setType] = useState<'in' | 'out'>('in');
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!open) return;
    setAccountId(defaultAccountId ?? accounts.find((item) => item.isCentral)?.id ?? accounts[0]?.id ?? 0);
    setType('in');
    setAmount(null);
    setDate(today);
    setCategory('');
    setDescription('');
  }, [open, defaultAccountId, accounts, today]);

  const account = accounts.find((item) => item.id === accountId);
  const { busy, submit } = useSubmit(
    async () => {
      if (!amount || amount <= 0) throw new Error('Informe o valor.');
      if (!category.trim()) throw new Error('Escolha ou digite a categoria.');
      await createMovement({ accountId, type, amount, date, category: category.trim(), description: description.trim() || null });
    },
    type === 'in' ? 'Entrada lançada.' : 'Saída lançada.',
    onSaved
  );
  const suggestions = type === 'in' ? IN_CATEGORIES : OUT_CATEGORIES;

  return (
    <ModalShell open={open} title="Lançar movimentação" onClose={onClose} panelClassName={MODAL_BG}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1" role="radiogroup" aria-label="Tipo">
          {(['in', 'out'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={type === option}
              onClick={() => {
                setType(option);
                setCategory('');
              }}
              className={clsx(
                'h-9 rounded-lg text-[14px] font-medium transition-colors',
                type === option ? (option === 'in' ? 'bg-ok/15 text-ok' : 'bg-danger/15 text-danger') : 'text-text-secondary'
              )}
            >
              {option === 'in' ? 'Entrada' : 'Saída'}
            </button>
          ))}
        </div>
        <Field label="Conta" hint={account ? `Aberta em ${br(account.openingDate)}` : undefined}>
          <Select value={accountId} onChange={(event) => setAccountId(Number(event.target.value))} className={inputCls}>
            {accounts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Valor">
            <MoneyInput value={amount} onChange={setAmount} autoFocus />
          </Field>
          <Field label="Data">
            <DateField value={date} onChange={setDate} min={account?.openingDate} max={today} />
          </Field>
        </div>
        <Field label="Categoria">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {suggestions.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                className={clsx(
                  'rounded-full px-3 py-1 text-[12.5px] font-medium',
                  category === item ? 'bg-primary text-on-primary' : 'bg-white/[0.06] text-text-secondary hover:text-text-primary'
                )}
              >
                {item}
              </button>
            ))}
          </div>
          <input
            maxLength={60}
            placeholder="Ou digite outra categoria"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Descrição (opcional)">
          <input maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} className={inputCls} />
        </Field>
        <Footer onCancel={onClose} busy={busy} submitLabel={type === 'in' ? 'Lançar entrada' : 'Lançar saída'} />
      </form>
    </ModalShell>
  );
};

// ─── Transferência ────────────────────────────────────────────────────────────

export const TransferDialog = ({
  open,
  accounts,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  accounts: FinanceAccount[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const central = accounts.find((item) => item.isCentral);
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState('');

  // Padrão do dia a dia: de uma conta de recebimento para o caixa central.
  useEffect(() => {
    if (!open) return;
    const firstReceiving = accounts.find((item) => !item.isCentral);
    setFrom(firstReceiving?.id ?? accounts[0]?.id ?? 0);
    setTo(central?.id ?? accounts[1]?.id ?? 0);
    setAmount(null);
    setDate(today);
    setDescription('');
  }, [open, accounts, central, today]);

  const source = accounts.find((item) => item.id === from);
  const minDate = [source?.openingDate, accounts.find((item) => item.id === to)?.openingDate].filter(Boolean).sort().pop();
  const { busy, submit } = useSubmit(
    async () => {
      if (from === to) throw new Error('Escolha duas contas diferentes.');
      if (!amount || amount <= 0) throw new Error('Informe o valor.');
      await createTransfer({ fromAccountId: from, toAccountId: to, amount, date, description: description.trim() || null });
    },
    'Transferência registrada.',
    onSaved
  );

  const select = (value: number, onChange: (value: number) => void) => (
    <Select value={value} onChange={(event) => onChange(Number(event.target.value))} className={inputCls}>
      {accounts.map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}
          {item.balance !== null ? ` · ${brl(item.balance)}` : ''}
        </option>
      ))}
    </Select>
  );

  return (
    <ModalShell open={open} title="Transferir entre contas" onClose={onClose} panelClassName={MODAL_BG}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Sai de">{select(from, setFrom)}</Field>
          <Field label="Entra em">{select(to, setTo)}</Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Valor" hint={source?.balance != null ? `Saldo de ${source.name}: ${brl(source.balance)}` : undefined}>
            <MoneyInput value={amount} onChange={setAmount} autoFocus />
          </Field>
          <Field label="Data">
            <DateField value={date} onChange={setDate} min={minDate} max={today} />
          </Field>
        </div>
        <Field label="Descrição (opcional)">
          <input maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} className={inputCls} />
        </Field>
        <p className="text-[12.5px] text-text-muted">Transferência não é receita nem despesa: não entra na DRE e não muda o saldo total.</p>
        <Footer onCancel={onClose} busy={busy} submitLabel="Transferir" />
      </form>
    </ModalShell>
  );
};

// ─── Tabela de taxas (RN-21/RN-22) ────────────────────────────────────────────

const pctInput = (value: number | null) => (value === null ? '' : String(value).replace('.', ','));
const parsePct = (raw: string): number | null => {
  const clean = raw.replace(',', '.').replace(/[^\d.]/g, '');
  if (!clean) return null;
  const value = Number(clean);
  return Number.isFinite(value) ? Math.min(value, 99) : null;
};

/** Taxa paga pelo cliente por conta × forma × parcelas. Vazio = sem taxa. */
export const FeesDialog = ({ open, accounts, onClose }: { open: boolean; accounts: FinanceAccount[]; onClose: () => void }) => {
  const active = accounts.filter((item) => item.isActive);
  const [accountId, setAccountId] = useState(0);
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [pix, setPix] = useState('');
  const [card, setCard] = useState<string[]>(Array(12).fill(''));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAccountId(active.find((item) => item.name.toLowerCase().includes('infinite'))?.id ?? active[0]?.id ?? 0);
    setLoading(true);
    void getSalePaymentOptions()
      .then((data) => setFees(data.fees))
      .catch(() => setFees([]))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const of = (method: 'pix' | 'credit_card', installments: number) =>
      fees.find((fee) => fee.accountId === accountId && fee.method === method && fee.installments === installments)?.feePct ?? null;
    setPix(pctInput(of('pix', 1)));
    setCard(Array.from({ length: 12 }, (_, index) => pctInput(of('credit_card', index + 1))));
  }, [fees, accountId]);

  const { busy, submit } = useSubmit(
    async () => {
      await savePaymentFees(accountId, 'pix', [{ installments: 1, feePct: parsePct(pix) }]);
      await savePaymentFees(accountId, 'credit_card', card.map((value, index) => ({ installments: index + 1, feePct: parsePct(value) })));
    },
    'Taxas salvas.',
    onClose
  );

  return (
    <ModalShell open={open} title="Taxas de pagamento" onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(560px,94vw)]')}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <p className="text-[13px] text-text-secondary">
          Percentual que o cliente paga a mais em cada forma de pagamento. A venda manual soma a taxa ao valor cobrado; o faturamento fica com o valor do pedido.
        </p>
        <Field label="Conta">
          <Select value={accountId} onChange={(event) => setAccountId(Number(event.target.value))} className={inputCls}>
            {active.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        {loading ? (
          <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : (
          <>
            <Field label="Pix (%)" hint="Vazio = sem taxa.">
              <input value={pix} onChange={(event) => setPix(event.target.value)} inputMode="decimal" className={clsx(inputCls, 'sm:max-w-[140px]')} placeholder="0" />
            </Field>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-text-secondary">Cartão de crédito (%)</span>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {card.map((value, index) => (
                  <label key={index} className="flex items-center gap-2">
                    <span className="w-7 shrink-0 text-right text-[13px] tabular-nums text-text-muted">{index + 1}x</span>
                    <input
                      value={value}
                      inputMode="decimal"
                      placeholder="—"
                      onChange={(event) => setCard((current) => current.map((item, i) => (i === index ? event.target.value : item)))}
                      className={clsx(inputCls, 'h-9 px-2 text-center')}
                      aria-label={`Taxa do cartão em ${index + 1}x`}
                    />
                  </label>
                ))}
              </div>
            </div>
          </>
        )}
        <Footer onCancel={onClose} busy={busy} submitLabel="Salvar taxas" />
      </form>
    </ModalShell>
  );
};
