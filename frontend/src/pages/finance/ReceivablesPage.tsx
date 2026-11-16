import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Phone, Plus, Search, Undo2 } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Tabs from '@/components/ui/Tabs';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import MoneyInput from '@/components/ui/MoneyInput';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import {
  getReceipts,
  getReceivables,
  markSaleAsFiado,
  receiveReceivable,
  searchManualSales,
  undoReceipt,
  type ManualSaleLookup,
  type Receivable,
  type ReceivableReceipt
} from '@/services/receivables.service';
import { Field, Footer, inputCls, useSubmit } from './AccountDialogs';
import { dueText, RECEIVABLE_STATUS_LABELS, receivablesSummary } from './salePayment';
import Select from '@/components/ui/Select';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (iso: string) => iso.split('-').reverse().join('/');
const localToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const phoneLink = (phone: string) => `tel:+${phone.replace(/\D/g, '').replace(/^(?!55)/, '55')}`;

const STATUS_TONE = { open: 'text-text-secondary', due_today: 'text-warn', overdue: 'text-danger', settled: 'text-ok' } as const;

type Account = { id: number; name: string; isActive: boolean; isCentral: boolean; openingDate: string };

// ─── Receber ──────────────────────────────────────────────────────────────────

const ReceiveDialog = ({
  receivable,
  accounts,
  today,
  onClose,
  onSaved
}: {
  receivable: Receivable | null;
  accounts: Account[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const active = accounts.filter((item) => item.isActive);
  const [accountId, setAccountId] = useState(0);
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  useEffect(() => {
    if (!receivable) return;
    setAccountId(active.find((item) => item.isCentral)?.id ?? active[0]?.id ?? 0);
    setAmount(receivable.openAmount);
    setDate(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receivable, today]);
  const account = active.find((item) => item.id === accountId);
  const { busy, submit } = useSubmit(
    async () => {
      if (!receivable) return;
      if (!amount || amount <= 0) throw new Error('Informe o valor.');
      const settled = await receiveReceivable({ receivableId: receivable.id, accountId, amount, date });
      if (settled) toast.info('Fiado quitado: a venda entrou no faturamento.');
    },
    'Recebimento registrado.',
    onSaved
  );

  return (
    <ModalShell open={Boolean(receivable)} title="Receber fiado" onClose={onClose} panelClassName={MODAL_BG}>
      {receivable && (
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className={clsx('p-3', GLASS_CARD)}>
            <span className="block text-[14px] font-medium text-text-primary">{receivable.clientName ?? 'Cliente'} · venda #{receivable.saleOrderId}</span>
            <span className="block text-[12.5px] text-text-muted">
              Vendido em {br(receivable.saleDate)} · vence {br(receivable.dueDate)} · {brl(receivable.amount)}
              {receivable.received > 0 && ` · já recebido ${brl(receivable.received)}`}
            </span>
          </div>
          <Field label="Conta que recebeu" hint={account ? `Aberta em ${br(account.openingDate)}` : undefined}>
            <Select value={accountId} onChange={(event) => setAccountId(Number(event.target.value))} className={inputCls}>
              {active.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Valor recebido" hint={`Falta ${brl(receivable.openAmount)}. Parcial é permitido.`}>
              <MoneyInput value={amount} onChange={setAmount} autoFocus />
            </Field>
            <Field label="Data">
              <DateField value={date} onChange={setDate} min={account?.openingDate} max={today} />
            </Field>
          </div>
          <p className="text-[12.5px] text-text-secondary">Ao quitar, a venda entra no faturamento na data deste recebimento.</p>
          <Footer onCancel={onClose} busy={busy} submitLabel="Receber" />
        </form>
      )}
    </ModalShell>
  );
};

// ─── Marcar venda antiga como fiado ───────────────────────────────────────────

const MarkFiadoDialog = ({ open, today, onClose, onSaved }: { open: boolean; today: string; onClose: () => void; onSaved: () => void }) => {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  const [sale, setSale] = useState<ManualSaleLookup | null>(null);
  const [dueDate, setDueDate] = useState(today);
  useEffect(() => {
    if (!open) return;
    setTerm('');
    setDebounced('');
    setSale(null);
    setDueDate(today);
  }, [open, today]);
  // Busca enquanto digita (espera 250 ms parado).
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(timer);
  }, [term]);

  const results = useQuery({
    queryKey: ['finance', 'manual-sale-search', debounced],
    queryFn: () => searchManualSales(debounced),
    enabled: open && !sale && debounced.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000
  });

  const { busy, submit } = useSubmit(
    async () => {
      if (!sale || sale.blocker) throw new Error('Escolha uma venda que possa virar fiado.');
      await markSaleAsFiado(sale.saleOrderId, dueDate);
    },
    'Venda marcada como fiado. Saiu do faturamento até ser recebida.',
    onSaved
  );

  const list = results.data ?? [];
  return (
    <ModalShell open={open} title="Marcar venda como fiado" onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(600px,94vw)]')}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <p className="text-[13px] text-text-secondary">
          Para vendas manuais gravadas como pagas que o cliente ainda não pagou. A venda sai do faturamento e volta quando for recebida. Fica registrado quem marcou.
        </p>

        {sale ? (
          <div className={clsx('flex items-start gap-3 p-3', GLASS_CARD)}>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-medium text-text-primary">
                {sale.clientName ?? 'Cliente'} · venda #{sale.saleOrderId}
              </span>
              <span className="block truncate text-[12.5px] text-text-muted">
                {[br(sale.saleDate), brl(sale.total), sale.products].filter(Boolean).join(' · ')}
              </span>
            </span>
            <button type="button" onClick={() => setSale(null)} className="shrink-0 text-[13px] font-medium text-primary hover:underline">
              Trocar
            </button>
          </div>
        ) : (
          <div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                className={clsx(inputCls, 'pl-9')}
                placeholder="Nome do cliente, telefone, produto ou número da venda"
                aria-label="Buscar venda"
                autoFocus
              />
            </div>
            {debounced.length >= 2 && (
              <div className={clsx('mt-2 max-h-[320px] overflow-y-auto', GLASS_CARD)}>
                {results.isPending ? (
                  <div className="h-16 animate-pulse" />
                ) : list.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[13px] text-text-muted">Nenhuma venda manual encontrada.</p>
                ) : (
                  <ul className="divide-y divide-white/[0.06]">
                    {list.map((item) => (
                      <li key={item.saleOrderId}>
                        <button
                          type="button"
                          disabled={Boolean(item.blocker)}
                          onClick={() => setSale(item)}
                          className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-white/[0.04] disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] text-text-primary">
                              {item.clientName ?? 'Cliente'} <span className="text-[12px] text-text-muted">· venda #{item.saleOrderId}</span>
                            </span>
                            <span className="block truncate text-[12px] text-text-muted">
                              {[br(item.saleDate), item.clientPhone, item.products].filter(Boolean).join(' · ')}
                            </span>
                            {item.blocker && <span className="block text-[12px] text-warn">{item.blocker}</span>}
                          </span>
                          <span className="shrink-0 text-[14px] font-medium tabular-nums text-text-primary">{brl(item.total)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {sale && (
          <Field label="Vencimento combinado">
            <DateField value={dueDate} onChange={setDueDate} />
          </Field>
        )}
        <Footer onCancel={onClose} busy={busy} submitLabel="Marcar como fiado" />
      </form>
    </ModalShell>
  );
};

// ─── Detalhe ──────────────────────────────────────────────────────────────────

const ReceivableDrawer = ({
  receivable,
  canReceive,
  canUndo,
  onClose,
  onReceive,
  onChanged
}: {
  receivable: Receivable | null;
  canReceive: boolean;
  canUndo: boolean;
  onClose: () => void;
  onReceive: (item: Receivable) => void;
  onChanged: () => void;
}) => {
  const [receipts, setReceipts] = useState<ReceivableReceipt[] | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  useEffect(() => {
    setReceipts(null);
    setConfirm(null);
    if (receivable) void getReceipts(receivable.id).then(setReceipts).catch(() => setReceipts([]));
  }, [receivable]);

  const undo = async (transactionId: number) => {
    try {
      await undoReceipt(transactionId);
      toast.success('Recebimento desfeito.');
      onChanged();
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao desfazer.');
    }
  };

  return (
    <SideDrawer open={receivable !== null} onClose={onClose} title="Fiado" panelClassName="w-[min(460px,100vw)]">
      {receivable && (
        <div className="space-y-5">
          <div>
            <span className="block text-[17px] font-semibold text-text-primary">{receivable.clientName ?? 'Cliente'}</span>
            <span className="mt-0.5 block text-[13px] text-text-secondary">
              Venda #{receivable.saleOrderId} · {receivable.origin === 'marked' ? 'marcada como fiado depois' : 'vendida como fiado'}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-[13px]">
            {[
              ['Valor', brl(receivable.amount)],
              ['Situação', RECEIVABLE_STATUS_LABELS[receivable.status]],
              ['Data da venda', br(receivable.saleDate)],
              ['Vencimento', br(receivable.dueDate)],
              ['Recebido', brl(receivable.received)],
              ['Falta', brl(receivable.openAmount)],
              ['Vendedor', receivable.sellerName ?? '—'],
              ['Telefone', receivable.clientPhone ?? '—']
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-text-muted">{label}</dt>
                <dd className="tabular-nums text-text-primary">{value}</dd>
              </div>
            ))}
          </dl>
          {receivable.createdByEmail && <p className="text-[12px] text-text-muted">Registrado por {receivable.createdByEmail}</p>}
          <div className="flex flex-wrap gap-2">
            {canReceive && receivable.status !== 'settled' && (
              <Button variant="primary" size="sm" onClick={() => onReceive(receivable)}>
                Receber
              </Button>
            )}
            {receivable.clientPhone && (
              <a href={phoneLink(receivable.clientPhone)} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-[13px] font-medium text-text-primary hover:bg-white/[0.1]">
                <Phone className="h-3.5 w-3.5" /> Ligar
              </a>
            )}
          </div>
          <section className={clsx('border-t pt-4', GLASS_DIVIDER)}>
            <h3 className="mb-2 text-[14px] font-semibold text-text-primary">Recebimentos</h3>
            {receipts === null ? (
              <div className="h-12 animate-pulse rounded-lg bg-white/[0.03]" />
            ) : receipts.length === 0 ? (
              <p className="text-[13px] text-text-muted">Nenhum recebimento ainda.</p>
            ) : (
              <ul className="space-y-2">
                {receipts.map((receipt) => (
                  <li key={receipt.transactionId} className="flex items-center gap-2 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="block tabular-nums text-text-primary">
                        {br(receipt.date)} · {brl(receipt.amount)}
                      </span>
                      <span className="block truncate text-[12px] text-text-muted">{[receipt.accountName, receipt.userEmail].filter(Boolean).join(' · ')}</span>
                    </span>
                    {canUndo &&
                      (confirm === receipt.transactionId ? (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
                            Não
                          </Button>
                          <Button variant="danger" size="sm" onClick={() => void undo(receipt.transactionId)}>
                            Desfazer
                          </Button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirm(receipt.transactionId)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-danger/10 hover:text-danger"
                          aria-label="Desfazer recebimento"
                        >
                          <Undo2 className="h-4 w-4" />
                        </button>
                      ))}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </SideDrawer>
  );
};

// ─── Página ───────────────────────────────────────────────────────────────────

type Tab = 'open' | 'due_today' | 'overdue' | 'settled';

const ReceivablesPage = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const query = useQuery({ queryKey: ['finance', 'receivables'], queryFn: () => getReceivables(), placeholderData: keepPreviousData });
  const today = query.data?.today || localToday();
  const items = useMemo(() => query.data?.receivables ?? [], [query.data]);
  const summary = useMemo(() => receivablesSummary(items), [items]);
  const [tab, setTab] = useState<Tab>('open');
  const [receiving, setReceiving] = useState<Receivable | null>(null);
  const [opened, setOpened] = useState<Receivable | null>(null);
  const [marking, setMarking] = useState(false);

  const visible = items.filter((item) => (tab === 'open' ? item.status !== 'settled' : item.status === tab));
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['finance'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const canReceive = can('receivables', 'create') || can('receivables', 'edit');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contas a receber"
        description="Vendas no fiado: entram no faturamento quando recebidas"
        action={
          can('receivables', 'edit') ? (
            <Button variant="secondary" onClick={() => setMarking(true)}>
              <Plus className="h-4 w-4" /> Marcar venda como fiado
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { key: 'open' as const, label: 'Em aberto', data: summary.open, tone: 'text-text-primary' },
          { key: 'due_today' as const, label: 'Vence hoje', data: summary.dueToday, tone: summary.dueToday.count ? 'text-warn' : 'text-text-primary' },
          { key: 'overdue' as const, label: 'Vencido', data: summary.overdue, tone: summary.overdue.count ? 'text-danger' : 'text-text-primary' }
        ].map((card) => (
          <button key={card.key} type="button" onClick={() => setTab(card.key)} aria-pressed={tab === card.key} className={clsx('p-4 text-left', GLASS_CARD, tab === card.key && 'border-primary/30')}>
            <span className="block text-[13px] text-text-secondary">{card.label}</span>
            <span className={clsx('mt-1 block text-[22px] font-semibold tabular-nums', card.tone)}>{brl(card.data.total)}</span>
            <span className="mt-0.5 block text-[12px] text-text-muted">
              {card.data.count} fiado{card.data.count !== 1 ? 's' : ''}
            </span>
          </button>
        ))}
      </div>

      <section className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
        <div className="mb-3">
          <Tabs
            items={[
              { value: 'open', label: 'Em aberto', count: summary.open.count },
              { value: 'due_today', label: 'Vence hoje', count: summary.dueToday.count },
              { value: 'overdue', label: 'Vencidos', count: summary.overdue.count },
              { value: 'settled', label: 'Recebidos no mês' }
            ]}
            value={tab}
            onChange={(value) => setTab(value as Tab)}
          />
        </div>
        {query.isPending ? (
          <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : query.error && !query.data ? (
          <EmptyState title="Não foi possível carregar o fiado" description={query.error instanceof Error ? query.error.message : undefined} action={<Button onClick={() => void query.refetch()}>Tentar de novo</Button>} />
        ) : visible.length === 0 ? (
          <EmptyState title="Nada aqui" description="Vendas no fiado aparecem aqui até serem recebidas." />
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {visible.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5">
                <button type="button" onClick={() => setOpened(item)} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-[14px] text-text-primary">
                    {item.clientName ?? 'Cliente'} <span className="text-[12px] text-text-muted">· venda #{item.saleOrderId}</span>
                  </span>
                  <span className="block truncate text-[12px] text-text-muted">
                    {[`vendido em ${br(item.saleDate)}`, item.sellerName, item.clientPhone, item.origin === 'marked' ? 'marcado depois' : null].filter(Boolean).join(' · ')}
                  </span>
                </button>
                <span className="shrink-0 text-right">
                  <span className="block text-[14px] font-medium tabular-nums text-text-primary">{brl(item.status === 'settled' ? item.amount : item.openAmount)}</span>
                  <span className={clsx('block text-[12px]', STATUS_TONE[item.status])}>
                    {dueText(item.status, item.dueDate, item.daysLate)}
                    {item.status !== 'settled' && item.received > 0 && ' · parcial'}
                  </span>
                </span>
                <span className="w-20 shrink-0 text-right">
                  {item.status !== 'settled' && canReceive && (
                    <Button variant="secondary" size="sm" onClick={() => setReceiving(item)}>
                      Receber
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ReceiveDialog
        receivable={receiving}
        accounts={query.data?.accounts ?? []}
        today={today}
        onClose={() => setReceiving(null)}
        onSaved={() => {
          setReceiving(null);
          refresh();
        }}
      />
      <MarkFiadoDialog
        open={marking}
        today={today}
        onClose={() => setMarking(false)}
        onSaved={() => {
          setMarking(false);
          refresh();
        }}
      />
      <ReceivableDrawer
        receivable={opened}
        canReceive={canReceive}
        canUndo={can('receivables', 'delete')}
        onClose={() => setOpened(null)}
        onReceive={(item) => {
          setOpened(null);
          setReceiving(item);
        }}
        onChanged={refresh}
      />
    </div>
  );
};

export default ReceivablesPage;
