import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw, Search, Trash2 } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_POPOVER, MODAL_BG } from '@/styles/glass';
import { Field, Footer, inputCls, useSubmit } from '@/pages/finance/AccountDialogs';
import { searchProducts } from '@/services/products.service';
import {
  getExchangeRate,
  payPurchase,
  receivePurchase,
  savePurchase,
  saveSupplierTerms,
  type PaymentAccountOption,
  type PurchaseDetail,
  type SupplierOption
} from '@/services/purchases.service';
import { addDays, money, pricePurchase, qty, type Currency, type FreightMode } from './purchaseMath';
import Select from '@/components/ui/Select';

const br = (iso: string) => iso.split('-').reverse().join('/');

/** Número com vírgula ou ponto; vazio = null. */
export const DecimalInput = ({
  value,
  onChange,
  placeholder,
  className,
  autoFocus
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) => {
  const [text, setText] = useState(value === null ? '' : String(value).replace('.', ','));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      setText(value === null ? '' : String(value).replace('.', ','));
      last.current = value;
    }
  }, [value]);
  return (
    <input
      inputMode="decimal"
      autoFocus={autoFocus}
      value={text}
      placeholder={placeholder}
      className={clsx(inputCls, className)}
      onChange={(event) => {
        const raw = event.target.value.replace(/[^\d.,]/g, '');
        setText(raw);
        const parsed = raw === '' ? null : Number(raw.replace(/\./g, '').replace(',', '.'));
        const next = parsed === null || Number.isNaN(parsed) ? null : parsed;
        last.current = next;
        onChange(next);
      }}
    />
  );
};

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
          'h-9 rounded-lg text-[13.5px] font-medium transition-colors',
          value === option.value ? 'bg-white/[0.09] text-text-primary' : 'text-text-secondary hover:text-text-primary'
        )}
      >
        {option.label}
      </button>
    ))}
  </div>
);

interface ItemLine {
  key: string;
  productId: number;
  name: string;
  code: string;
  quantity: number | null;
  unitPrice: number | null;
}

/** Busca de produto para incluir na compra. */
const ProductPicker = ({ onPick, exclude }: { onPick: (product: { id: number; name: string; code: string }) => void; exclude: number[] }) => {
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [term]);
  const results = useQuery({
    queryKey: ['purchases', 'product-search', debounced],
    queryFn: () => searchProducts({ search: debounced, limit: 8 }),
    enabled: debounced.length >= 2,
    staleTime: 60_000
  });
  const options = (results.data ?? []).filter((product) => !exclude.includes(Number(product.id)));
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
      <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Buscar produto por nome ou código" className={clsx(inputCls, 'pl-9')} />
      {debounced.length >= 2 && (
        <div className={clsx('absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl p-1', GLASS_POPOVER)}>
          {results.isFetching && !results.data ? (
            <p className="px-3 py-2 text-[13px] text-text-muted">Buscando…</p>
          ) : options.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-text-muted">Nenhum produto encontrado.</p>
          ) : (
            options.map((product) => (
              <button
                key={product.id}
                type="button"
                onClick={() => {
                  onPick({ id: Number(product.id), name: product.name, code: product.code });
                  setTerm('');
                  setDebounced('');
                }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13.5px] text-text-primary hover:bg-white/[0.06]"
              >
                <span className="min-w-0 truncate">{product.name}</span>
                <span className="shrink-0 text-[12px] text-text-muted">{product.code}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

let lineSeq = 0;
const newKey = () => `line-${++lineSeq}`;

// ─── Compra ───────────────────────────────────────────────────────────────────

export const PurchaseDialog = ({
  open,
  editing,
  suppliers,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  /** Compra em rascunho para editar; null = nova. */
  editing: PurchaseDetail | null;
  suppliers: SupplierOption[];
  today: string;
  onClose: () => void;
  onSaved: (id: number) => void;
}) => {
  const [supplierId, setSupplierId] = useState(0);
  const [orderDate, setOrderDate] = useState(today);
  const [currency, setCurrency] = useState<Currency>('BRL');
  const [rate, setRate] = useState<number | null>(null);
  const [rateSource, setRateSource] = useState<'ptax' | 'manual' | null>(null);
  const [rateInfo, setRateInfo] = useState<string | null>(null);
  const [rateLoading, setRateLoading] = useState(false);
  const [freightSupplierId, setFreightSupplierId] = useState<number | null>(null);
  const [freightMode, setFreightMode] = useState<FreightMode>('percent');
  const [freightValue, setFreightValue] = useState<number | null>(null);
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [deliveryTouched, setDeliveryTouched] = useState(false);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<ItemLine[]>([]);

  const productSuppliers = suppliers.filter((item) => item.kind === 'supplier' && (item.isActive || item.id === supplierId));
  const freighters = suppliers.filter((item) => item.kind === 'freight' && (item.isActive || item.id === freightSupplierId));
  const supplier = suppliers.find((item) => item.id === supplierId);

  useEffect(() => {
    if (!open) return;
    const purchase = editing?.purchase;
    setSupplierId(purchase?.supplierId ?? 0);
    setOrderDate(purchase?.orderDate ?? today);
    setCurrency(purchase?.currency ?? 'BRL');
    setRate(purchase?.exchangeRate ?? null);
    setRateSource(purchase?.exchangeRateSource ?? null);
    setRateInfo(null);
    setFreightSupplierId(purchase?.freightSupplierId ?? null);
    setFreightMode(purchase?.freightMode ?? 'percent');
    setFreightValue(purchase?.freightValue ?? null);
    setExpectedDelivery(purchase?.expectedDelivery ?? '');
    setDeliveryTouched(Boolean(purchase?.expectedDelivery));
    setNotes(purchase?.notes ?? '');
    setLines(
      (editing?.items ?? []).map((item) => ({
        key: newKey(),
        productId: item.productId,
        name: item.productName,
        code: item.productCode,
        quantity: item.quantity,
        unitPrice: item.unitPrice
      }))
    );
  }, [open, editing, today]);

  // Entrega prevista sugerida pelo prazo do fornecedor (RN-56), até a pessoa mexer.
  useEffect(() => {
    if (!open || deliveryTouched) return;
    setExpectedDelivery(supplier?.leadTimeDays != null ? addDays(orderDate, supplier.leadTimeDays) : '');
  }, [open, supplier, orderDate, deliveryTouched]);

  const fetchRate = async (date: string) => {
    setRateLoading(true);
    try {
      const quote = await getExchangeRate(date);
      setRate(quote.rate);
      setRateSource('ptax');
      setRateInfo(`PTAX de venda do Banco Central de ${br(quote.quotedOn)}`);
    } catch (error) {
      setRateInfo(error instanceof Error ? error.message : 'Não foi possível buscar a cotação.');
    } finally {
      setRateLoading(false);
    }
  };

  // Compra em dólar: busca a cotação do dia sozinha quando ainda não há uma digitada (RN-52).
  useEffect(() => {
    if (!open || currency !== 'USD' || rateSource === 'manual') return;
    if (editing?.purchase.currency === 'USD' && editing.purchase.orderDate === orderDate && rate) return;
    void fetchRate(orderDate);
  }, [open, currency, orderDate]);

  const priced = useMemo(
    () =>
      pricePurchase({
        currency,
        exchangeRate: rate,
        freightMode: freightSupplierId ? freightMode : null,
        freightValue: freightSupplierId ? freightValue : null,
        items: lines.map((line) => ({ quantity: line.quantity ?? 0, unitPrice: line.unitPrice ?? 0 }))
      }),
    [currency, rate, freightSupplierId, freightMode, freightValue, lines]
  );

  const updateLine = (key: string, patch: Partial<ItemLine>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const { busy, submit } = useSubmit(
    async () => {
      if (!supplierId) throw new Error('Escolha o fornecedor.');
      if (lines.length === 0) throw new Error('Inclua pelo menos um produto.');
      if (lines.some((line) => !line.quantity || line.quantity <= 0)) throw new Error('Informe a quantidade de todos os produtos.');
      if (lines.some((line) => line.unitPrice === null)) throw new Error('Informe o preço de todos os produtos.');
      if (currency === 'USD' && !rate) throw new Error('Informe a cotação do dólar.');
      const id = await savePurchase({
        id: editing?.purchase.id,
        supplierId,
        orderDate,
        currency,
        exchangeRate: currency === 'USD' ? rate : null,
        exchangeRateSource: currency === 'USD' ? rateSource ?? 'manual' : null,
        freightSupplierId,
        freightMode: freightSupplierId ? freightMode : null,
        freightValue: freightSupplierId ? freightValue : null,
        expectedDelivery: expectedDelivery || null,
        notes: notes.trim() || null,
        items: lines.map((line) => ({ productId: line.productId, quantity: line.quantity ?? 0, unitPrice: line.unitPrice ?? 0 }))
      });
      onSaved(id);
    },
    editing ? 'Compra atualizada.' : 'Compra salva como rascunho.',
    () => undefined
  );

  return (
    <ModalShell open={open} title={editing ? `Editar compra #${editing.purchase.id}` : 'Nova compra'} onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(880px,96vw)]')}>
      <form className="space-y-5" onSubmit={(event) => void submit(event)}>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="Fornecedor" hint={supplier ? (supplier.leadTimeDays != null ? `Prazo de entrega: ${supplier.leadTimeDays} dias` : 'Sem prazo de entrega no cadastro') : undefined}>
              <Select value={supplierId} onChange={(event) => setSupplierId(Number(event.target.value))} className={inputCls}>
                <option value={0}>Escolher fornecedor</option>
                {productSuppliers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Data da compra">
            <DateField value={orderDate} onChange={setOrderDate} max={today} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Moeda">
            <Segmented
              value={currency}
              options={[
                { value: 'BRL', label: 'Real (R$)' },
                { value: 'USD', label: 'Dólar (US$)' }
              ]}
              onChange={(value) => {
                setCurrency(value);
                if (value === 'BRL') {
                  setRateSource(null);
                  setRateInfo(null);
                }
              }}
            />
          </Field>
          {currency === 'USD' && (
            <div className="sm:col-span-2">
              <Field label="Cotação do dólar (R$)" hint={rateSource === 'manual' ? 'Ajustada à mão' : rateInfo ?? undefined}>
                <div className="flex gap-2">
                  <DecimalInput
                    value={rate}
                    onChange={(value) => {
                      setRate(value);
                      setRateSource('manual');
                      setRateInfo(null);
                    }}
                    placeholder="5,4321"
                  />
                  <Button variant="secondary" onClick={() => void fetchRate(orderDate)} disabled={rateLoading} aria-label="Buscar cotação do dia">
                    <RefreshCw className={clsx('h-4 w-4', rateLoading && 'animate-spin')} /> Do dia
                  </Button>
                </div>
              </Field>
            </div>
          )}
        </div>

        <section>
          <h4 className="mb-2 text-[14px] font-semibold text-text-primary">Produtos</h4>
          <ProductPicker
            exclude={lines.map((line) => line.productId)}
            onPick={(product) => setLines((current) => [...current, { key: newKey(), productId: product.id, name: product.name, code: product.code, quantity: null, unitPrice: null }])}
          />
          {lines.length > 0 && (
            <div className={clsx('mt-3 overflow-x-auto', GLASS_CARD)}>
              <table className="w-full min-w-[640px] text-[13px]">
                <thead className="text-left text-[12px] text-text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Produto</th>
                    <th className="w-24 px-2 py-2 font-medium">Qtd.</th>
                    <th className="w-32 px-2 py-2 font-medium">Preço ({currency === 'USD' ? 'US$' : 'R$'})</th>
                    <th className="px-2 py-2 text-right font-medium">Frete (R$)</th>
                    <th className="px-2 py-2 text-right font-medium">Custo final (R$/un)</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {lines.map((line, index) => (
                    <tr key={line.key}>
                      <td className="px-3 py-2">
                        <span className="block max-w-[260px] truncate text-text-primary">{line.name}</span>
                        <span className="text-[11.5px] text-text-muted">{line.code}</span>
                      </td>
                      <td className="px-2 py-2">
                        <DecimalInput value={line.quantity} onChange={(value) => updateLine(line.key, { quantity: value })} className="h-9" />
                      </td>
                      <td className="px-2 py-2">
                        <DecimalInput value={line.unitPrice} onChange={(value) => updateLine(line.key, { unitPrice: value })} className="h-9" />
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{money(priced.items[index]?.freightShareBrl ?? 0)}</td>
                      <td className="px-2 py-2 text-right font-medium tabular-nums text-text-primary">
                        {priced.items[index]?.finalUnitCost ? money(priced.items[index].finalUnitCost) : '—'}
                      </td>
                      <td className="px-1 py-2">
                        <Button variant="ghost" size="sm" iconOnly aria-label="Tirar produto" onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          <Field label="Freteiro (opcional)">
            <Select value={freightSupplierId ?? ''} onChange={(event) => setFreightSupplierId(event.target.value ? Number(event.target.value) : null)} className={inputCls}>
              <option value="">Sem freteiro</option>
              {freighters.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          {freightSupplierId ? (
            <>
              <Field label="Frete">
                <Segmented
                  value={freightMode}
                  options={[
                    { value: 'percent', label: '% da compra' },
                    { value: 'fixed', label: 'Valor fechado' }
                  ]}
                  onChange={setFreightMode}
                />
              </Field>
              <Field label={freightMode === 'percent' ? '% sobre o total' : `Valor (${currency === 'USD' ? 'US$' : 'R$'})`}>
                <DecimalInput value={freightValue} onChange={setFreightValue} placeholder={freightMode === 'percent' ? '30' : '0,00'} />
              </Field>
            </>
          ) : (
            <p className="self-end pb-2 text-[12.5px] text-text-muted sm:col-span-2">
              {freighters.length === 0 ? 'Cadastre o freteiro em Fornecedores (tipo Freteiro) para ratear o frete.' : 'Sem frete do freteiro nesta compra.'}
            </p>
          )}
        </section>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Entrega prevista" hint={supplier?.leadTimeDays != null && !deliveryTouched ? 'Data da compra + prazo do fornecedor' : undefined}>
            <DateField
              value={expectedDelivery}
              onChange={(value) => {
                setExpectedDelivery(value);
                setDeliveryTouched(true);
              }}
              min={orderDate}
              placeholder="Sem previsão"
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Observação (opcional)">
              <input maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} className={inputCls} />
            </Field>
          </div>
        </div>

        <div className={clsx('grid gap-3 p-4 text-[13.5px] sm:grid-cols-3', GLASS_CARD)}>
          <div>
            <span className="block text-[12px] text-text-muted">Mercadoria</span>
            <span className="font-medium tabular-nums text-text-primary">{money(priced.goodsBrl)}</span>
            {currency === 'USD' && <span className="block text-[12px] text-text-muted">{money(priced.goods, 'USD')}</span>}
          </div>
          <div>
            <span className="block text-[12px] text-text-muted">Frete do freteiro</span>
            <span className="font-medium tabular-nums text-text-primary">{money(priced.freightBrl)}</span>
            {currency === 'USD' && priced.freight > 0 && <span className="block text-[12px] text-text-muted">{money(priced.freight, 'USD')}</span>}
          </div>
          <div>
            <span className="block text-[12px] text-text-muted">Total da compra</span>
            <span className="text-[16px] font-semibold tabular-nums text-text-primary">{money(priced.totalBrl)}</span>
          </div>
        </div>
        <p className="text-[12.5px] text-text-muted">
          O frete é rateado pelo valor de cada item. Custo final = preço × cotação + frete do item ÷ quantidade. A compra fica como rascunho até o pagamento.
        </p>

        <Footer onCancel={onClose} busy={busy} submitLabel={editing ? 'Salvar alterações' : 'Salvar rascunho'} />
      </form>
    </ModalShell>
  );
};

// ─── Pagamento ────────────────────────────────────────────────────────────────

export const PayPurchaseDialog = ({
  open,
  detail,
  accounts,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  detail: PurchaseDetail | null;
  accounts: PaymentAccountOption[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const active = accounts.filter((item) => item.isActive);
  const [accountId, setAccountId] = useState(0);
  const [date, setDate] = useState(today);
  useEffect(() => {
    if (!open) return;
    setAccountId(active[0]?.id ?? 0);
    setDate(today);
  }, [open, today]);
  const account = active.find((item) => item.id === accountId);
  const { busy, submit } = useSubmit(
    async () => {
      if (!detail) return;
      if (!accountId) throw new Error('Escolha a conta.');
      await payPurchase(detail.purchase.id, accountId, date);
    },
    'Pagamento registrado. A compra está em trânsito.',
    onSaved
  );
  if (!detail) return null;
  return (
    <ModalShell open={open} title={`Pagar compra #${detail.purchase.id}`} onClose={onClose} panelClassName={MODAL_BG}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <div className={clsx('space-y-1.5 p-4 text-[13.5px]', GLASS_CARD)}>
          <div className="flex justify-between gap-3">
            <span className="text-text-secondary">Fornecedor · {detail.purchase.supplierName}</span>
            <span className="tabular-nums text-text-primary">{money(detail.totals.goodsBrl)}</span>
          </div>
          {detail.totals.freightBrl > 0 && (
            <div className="flex justify-between gap-3">
              <span className="text-text-secondary">Freteiro · {detail.purchase.freightSupplierName}</span>
              <span className="tabular-nums text-text-primary">{money(detail.totals.freightBrl)}</span>
            </div>
          )}
          <div className="flex justify-between gap-3 border-t border-white/[0.06] pt-1.5 font-semibold">
            <span className="text-text-primary">Total</span>
            <span className="tabular-nums text-text-primary">{money(detail.totals.totalBrl)}</span>
          </div>
        </div>
        <Field label="Conta que pagou" hint={account ? `Aberta em ${br(account.openingDate)}` : undefined}>
          <Select value={accountId} onChange={(event) => setAccountId(Number(event.target.value))} className={inputCls}>
            {active.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Data do pagamento">
          <DateField value={date} onChange={setDate} min={account?.openingDate} max={today} />
        </Field>
        <p className="text-[12.5px] text-text-muted">
          Gera {detail.totals.freightBrl > 0 ? 'duas saídas' : 'uma saída'} no caixa na categoria Compra de estoque. Não entra na DRE: vira custo quando o produto for vendido.
        </p>
        <Footer onCancel={onClose} busy={busy} submitLabel="Registrar pagamento" />
      </form>
    </ModalShell>
  );
};

// ─── Recebimento ──────────────────────────────────────────────────────────────

export const ReceivePurchaseDialog = ({
  open,
  detail,
  today,
  onClose,
  onSaved
}: {
  open: boolean;
  detail: PurchaseDetail | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [date, setDate] = useState(today);
  const [amounts, setAmounts] = useState<Record<number, number | null>>({});
  useEffect(() => {
    if (!open || !detail) return;
    setDate(today);
    setAmounts(Object.fromEntries(detail.items.map((item) => [item.id, Math.max(item.quantity - item.receivedQuantity, 0)])));
  }, [open, detail, today]);
  const { busy, submit } = useSubmit(
    async () => {
      if (!detail) return;
      const items = detail.items.map((item) => ({ itemId: item.id, quantity: amounts[item.id] ?? 0 }));
      const over = detail.items.find((item) => (amounts[item.id] ?? 0) > item.quantity - item.receivedQuantity + 1e-9);
      if (over) throw new Error(`${over.productName}: só faltam ${qty(over.quantity - over.receivedQuantity)}.`);
      const result = await receivePurchase(detail.purchase.id, date, items);
      toast.info(result === 'received' ? 'Compra recebida por completo.' : 'Recebimento parcial: o restante continua em trânsito.');
    },
    'Entrada no estoque registrada.',
    onSaved
  );
  if (!detail) return null;
  return (
    <ModalShell open={open} title={`Receber compra #${detail.purchase.id}`} onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(640px,96vw)]')}>
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <Field label="Data da chegada">
          <DateField value={date} onChange={setDate} min={detail.purchase.paidOn ?? undefined} max={today} />
        </Field>
        <ul className={clsx('divide-y divide-white/[0.06]', GLASS_CARD)}>
          {detail.items.map((item) => {
            const open = item.quantity - item.receivedQuantity;
            return (
              <li key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] text-text-primary">{item.productName}</span>
                  <span className="text-[12px] text-text-muted">
                    Falta receber {qty(open)} de {qty(item.quantity)} · custo {money(item.finalUnitCost)}/un
                  </span>
                </span>
                <span className="w-28">
                  <DecimalInput value={amounts[item.id] ?? null} onChange={(value) => setAmounts((current) => ({ ...current, [item.id]: value }))} className="h-9" />
                </span>
              </li>
            );
          })}
        </ul>
        <p className="text-[12.5px] text-text-muted">
          A quantidade recebida entra no estoque com o custo final da compra. O que não chegou continua em trânsito.
        </p>
        <Footer onCancel={onClose} busy={busy} submitLabel="Dar entrada no estoque" />
      </form>
    </ModalShell>
  );
};

// ─── Fornecedores e freteiros ─────────────────────────────────────────────────

export const SupplierTermsDialog = ({
  open,
  suppliers,
  onClose,
  onSaved
}: {
  open: boolean;
  suppliers: SupplierOption[];
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [draft, setDraft] = useState<Record<number, { kind: 'supplier' | 'freight'; lead: number | null }>>({});
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setDraft(Object.fromEntries(suppliers.map((item) => [item.id, { kind: item.kind, lead: item.leadTimeDays }])));
    setFilter('');
  }, [open, suppliers]);
  const changed = suppliers.filter((item) => {
    const current = draft[item.id];
    return current && (current.kind !== item.kind || current.lead !== item.leadTimeDays);
  });
  const shown = suppliers.filter((item) => item.isActive && item.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const save = async () => {
    setBusy(true);
    try {
      for (const item of changed) {
        const current = draft[item.id];
        await saveSupplierTerms(item.id, current.kind, current.lead === null ? null : Math.round(current.lead));
      }
      toast.success('Fornecedores atualizados.');
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalShell open={open} title="Fornecedores e freteiros" onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(640px,96vw)]')}>
      <div className="space-y-4">
        <p className="text-[13px] text-text-secondary">
          Marque quem é freteiro (cobra o frete das compras do exterior) e o prazo de entrega de cada fornecedor, usado na entrega prevista e na compra sugerida.
        </p>
        <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filtrar por nome" className={inputCls} />
        <ul className={clsx('max-h-[50vh] divide-y divide-white/[0.06] overflow-y-auto', GLASS_CARD)}>
          {shown.map((item) => {
            const current = draft[item.id] ?? { kind: item.kind, lead: item.leadTimeDays };
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-text-primary">{item.name}</span>
                <Select
                  value={current.kind}
                  onChange={(event) => setDraft((all) => ({ ...all, [item.id]: { ...current, kind: event.target.value as 'supplier' | 'freight' } }))}
                  className={clsx(inputCls, 'h-9 w-32')}
                >
                  <option value="supplier">Fornecedor</option>
                  <option value="freight">Freteiro</option>
                </Select>
                <span className="flex w-36 items-center gap-2">
                  <DecimalInput value={current.lead} onChange={(value) => setDraft((all) => ({ ...all, [item.id]: { ...current, lead: value } }))} placeholder="Prazo" className="h-9" />
                  <span className="text-[12px] text-text-muted">dias</span>
                </span>
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Fechar
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy || changed.length === 0}>
            {busy ? 'Salvando…' : changed.length ? `Salvar ${changed.length}` : 'Salvar'}
          </Button>
        </div>
      </div>
    </ModalShell>
  );
};

