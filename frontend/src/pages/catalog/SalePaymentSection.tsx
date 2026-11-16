import clsx from 'clsx';
import { DateField } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_INPUT } from '@/styles/glass';
import {
  chargeFor,
  defaultAccountFor,
  feePctFor,
  METHOD_OPTIONS,
  type FeeRow,
  type SaleAccountOption,
  type SaleMethod,
  type SalePaymentDraft
} from '@/pages/finance/salePayment';
import Select from '@/components/ui/Select';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pctText = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
const selectCls = clsx('h-11 w-full px-3.5 text-sm text-text-primary', GLASS_INPUT);

/** Forma de pagamento da venda manual (RN-20): Pix, cartão com parcelas ou fiado com vencimento. */
const SalePaymentSection = ({
  draft,
  onChange,
  accounts,
  fees,
  today,
  includeDelivery,
  orderTotal
}: {
  draft: SalePaymentDraft;
  onChange: (draft: SalePaymentDraft) => void;
  accounts: SaleAccountOption[];
  fees: FeeRow[];
  today: string;
  includeDelivery: boolean;
  orderTotal: number;
}) => {
  const pct = feePctFor(fees, draft);
  const { fee, total } = chargeFor(orderTotal, pct);
  const setMethod = (method: SaleMethod) =>
    onChange({ ...draft, method, accountId: defaultAccountFor(method, accounts), installments: 1 });

  return (
    <section>
      <h4 className="text-[15px] font-semibold text-text-primary">Pagamento</h4>
      <div className={clsx('mt-3 space-y-4 p-4', GLASS_CARD)}>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.04] p-1" role="radiogroup" aria-label="Forma de pagamento">
          {METHOD_OPTIONS.map((option) => {
            const disabled = option.value === 'fiado' && includeDelivery;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={draft.method === option.value}
                disabled={disabled}
                title={disabled ? 'Fiado só em venda sem entrega' : undefined}
                onClick={() => setMethod(option.value)}
                className={clsx(
                  'h-9 rounded-lg text-[13.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                  draft.method === option.value ? 'bg-white/[0.09] text-text-primary' : 'text-text-secondary hover:text-text-primary'
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {draft.method === 'fiado' ? (
          <label className="block sm:max-w-xs">
            <span className="mb-1.5 block text-[13px] text-text-secondary">Vencimento</span>
            <DateField value={draft.dueDate} onChange={(dueDate) => onChange({ ...draft, dueDate })} min={today} placeholder="Escolher data" />
            <span className="mt-1.5 block text-[12.5px] text-text-secondary">
              Sem juros. Entra no faturamento quando for recebido; até lá fica em Contas a receber.
            </span>
          </label>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-[13px] text-text-secondary">Conta que recebeu</span>
              <Select
                value={draft.accountId ?? ''}
                onChange={(event) => onChange({ ...draft, accountId: event.target.value ? Number(event.target.value) : null })}
                className={selectCls}
              >
                <option value="">Escolher conta</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </label>
            {draft.method === 'credit_card' && (
              <label className="block">
                <span className="mb-1.5 block text-[13px] text-text-secondary">Parcelas</span>
                <Select value={draft.installments} onChange={(event) => onChange({ ...draft, installments: Number(event.target.value) })} className={selectCls}>
                  {Array.from({ length: 12 }, (_, index) => index + 1).map((count) => {
                    const rate = feePctFor(fees, { ...draft, installments: count });
                    return (
                      <option key={count} value={count}>
                        {count}x{rate ? ` · taxa ${pctText(rate)}` : ''}
                      </option>
                    );
                  })}
                </Select>
              </label>
            )}
          </div>
        )}

        {draft.method !== 'fiado' && (
          <p className="text-[12.5px] text-text-secondary">
            {pct > 0
              ? `Taxa de ${pctText(pct)} paga pelo cliente: cobrar ${brl(total)} (pedido ${brl(orderTotal)} + taxa ${brl(fee)}). O faturamento fica com o valor do pedido.`
              : 'Sem taxa para o cliente nesta forma de pagamento.'}
          </p>
        )}
      </div>
    </section>
  );
};

export default SalePaymentSection;
