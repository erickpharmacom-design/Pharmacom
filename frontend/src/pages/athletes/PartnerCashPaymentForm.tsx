import { Fragment, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import { getCurrentUserId, parseNumberSafe } from '@/lib/api';
import {
  createPartnerCashPayment,
  getPartnerPaymentAccounts,
  type PartnerAgreementSummary,
  type PartnerPaymentAccount
} from '@/services/partnerPayments.service';
import { formatCurrency } from '@/utils/format';

interface PartnerCashPaymentFormProps {
  partnerId: string;
  agreement: PartnerAgreementSummary;
  onBack: () => void;
  onCancel: () => void;
  onSuccess: () => void;
}

const PartnerCashPaymentForm = ({ partnerId, agreement, onBack, onCancel, onSuccess }: PartnerCashPaymentFormProps) => {
  const [accounts, setAccounts] = useState<PartnerPaymentAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const result = await getPartnerPaymentAccounts();
        if (!cancelled) setAccounts(result);
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Falha ao carregar contas financeiras.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const activeAccounts = accounts.filter((account) => account.isActive);
  const selectedAccount = activeAccounts.find((account) => account.accountId === selectedAccountId) ?? null;

  const accountOptions: SelectDropdownOption[] = activeAccounts.map((account) => ({
    value: account.accountId,
    label: `${account.accountName} · ${formatCurrency(account.currentBalance)}`
  }));

  const amount = parseNumberSafe(amountInput, 0);
  const remainingAfterAgreement = agreement.remainingBalance - amount;
  const remainingAfterAccount = selectedAccount ? selectedAccount.currentBalance - amount : null;

  const canConfirm =
    Boolean(selectedAccount) &&
    amount > 0 &&
    amount <= agreement.remainingBalance &&
    (selectedAccount ? amount <= selectedAccount.currentBalance : false) &&
    !isSubmitting;

  const handleConfirm = async () => {
    if (!canConfirm || !selectedAccount || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await createPartnerCashPayment({
        agreementId: agreement.agreementId,
        partnerId,
        accountId: selectedAccount.accountId,
        amount,
        notes,
        userId: getCurrentUserId()
      });
      toast.success('Pagamento registrado', { description: 'O pagamento em dinheiro foi registrado com sucesso.' });
      onSuccess();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao registrar o pagamento.';
      setSubmitError(message);
      toast.error('Não foi possível registrar o pagamento', { description: message });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        disabled={isSubmitting}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8fa0b8] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Voltar
      </button>

      {submitError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {submitError}
        </div>
      ) : null}

      {loading ? (
        <div className="h-11 w-full animate-pulse rounded-lg bg-white/[0.06]" />
      ) : loadError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {loadError}
        </div>
      ) : !activeAccounts.length ? (
        <p className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-8 text-center text-sm text-[#8fa0b8]">
          Nenhuma conta financeira disponível.
        </p>
      ) : (
        <Fragment>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">Conta</span>
            <SelectDropdown
              value={selectedAccountId}
              options={accountOptions}
              placeholder="Selecione a conta"
              ariaLabel="Selecionar conta financeira"
              onChange={setSelectedAccountId}
              disabled={isSubmitting}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">Valor do pagamento</span>
            <input
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              disabled={isSubmitting}
              placeholder="0,00"
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm text-[#eef5ff] outline-none transition-colors focus:border-primary/45"
            />
          </label>
        </Fragment>
      )}

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
          Observações (opcional)
        </span>
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          disabled={isSubmitting}
          className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-[#eef5ff] outline-none transition-colors focus:border-primary/45"
        />
      </label>

      <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-sm">
        <div className="flex justify-between text-[#9fb2ca]">
          <span>Saldo do acordo</span>
          <span className="font-medium text-[#eef5ff]">{formatCurrency(agreement.remainingBalance)}</span>
        </div>
        {selectedAccount ? (
          <div className="flex justify-between text-[#9fb2ca]">
            <span>Saldo da conta</span>
            <span className="font-medium text-[#eef5ff]">{formatCurrency(selectedAccount.currentBalance)}</span>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-white/10 pt-1.5 text-[#9fb2ca]">
          <span>Saldo do acordo após</span>
          <span className={`font-semibold ${remainingAfterAgreement < 0 ? 'text-rose-300' : 'text-[#eef5ff]'}`}>
            {formatCurrency(remainingAfterAgreement)}
          </span>
        </div>
        {remainingAfterAccount !== null ? (
          <div className="flex justify-between text-[#9fb2ca]">
            <span>Saldo da conta após</span>
            <span className={`font-semibold ${remainingAfterAccount < 0 ? 'text-rose-300' : 'text-[#eef5ff]'}`}>
              {formatCurrency(remainingAfterAccount)}
            </span>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-white/10 pt-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => void handleConfirm()}
          disabled={!canConfirm}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[160px]"
        >
          {isSubmitting ? (
            <Fragment>
              <ButtonSpinner className="text-background" />
              Confirmando...
            </Fragment>
          ) : (
            'Confirmar pagamento'
          )}
        </button>
      </div>
    </div>
  );
};

export default PartnerCashPaymentForm;
