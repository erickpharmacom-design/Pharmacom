import { Fragment, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import Button from '@/components/ui/Button';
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

const labelClassName = 'block text-[13px] text-text-secondary';
const fieldClassName =
  'w-full rounded-lg bg-white/[0.045] px-3 text-sm text-text-primary placeholder:text-text-muted outline-none transition-colors hover:bg-white/[0.07] focus:ring-1 focus:ring-primary/60 disabled:opacity-50';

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
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        disabled={isSubmitting}
        className="-ml-1 inline-flex h-8 items-center gap-1.5 rounded-md px-1 text-[13px] text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar
      </button>

      {submitError ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{submitError}</p> : null}

      {loading ? (
        <div className="h-10 w-full animate-pulse rounded-lg bg-white/[0.05]" />
      ) : loadError ? (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loadError}</p>
      ) : !activeAccounts.length ? (
        <p className="border-t border-line py-6 text-sm text-text-secondary">Nenhuma conta financeira disponível.</p>
      ) : (
        <Fragment>
          <label className="block space-y-1.5">
            <span className={labelClassName}>Conta</span>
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
            <span className={labelClassName}>Valor do pagamento</span>
            <input
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(event) => setAmountInput(event.target.value)}
              disabled={isSubmitting}
              placeholder="0,00"
              className={`${fieldClassName} h-10 tabular-nums`}
            />
          </label>
        </Fragment>
      )}

      <label className="block space-y-1.5">
        <span className={labelClassName}>Observações (opcional)</span>
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          disabled={isSubmitting}
          className={`${fieldClassName} resize-none py-2`}
        />
      </label>

      <dl className="space-y-1.5 border-t border-line pt-4 text-sm">
        <div className="flex justify-between gap-3 text-text-secondary">
          <dt>Saldo do acordo</dt>
          <dd className="tabular-nums text-text-primary">{formatCurrency(agreement.remainingBalance)}</dd>
        </div>
        {selectedAccount ? (
          <div className="flex justify-between gap-3 text-text-secondary">
            <dt>Saldo da conta</dt>
            <dd className="tabular-nums text-text-primary">{formatCurrency(selectedAccount.currentBalance)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-3 text-text-secondary">
          <dt>Saldo do acordo após</dt>
          <dd className={`font-semibold tabular-nums ${remainingAfterAgreement < 0 ? 'text-danger' : 'text-text-primary'}`}>
            {formatCurrency(remainingAfterAgreement)}
          </dd>
        </div>
        {remainingAfterAccount !== null ? (
          <div className="flex justify-between gap-3 text-text-secondary">
            <dt>Saldo da conta após</dt>
            <dd className={`font-semibold tabular-nums ${remainingAfterAccount < 0 ? 'text-danger' : 'text-text-primary'}`}>
              {formatCurrency(remainingAfterAccount)}
            </dd>
          </div>
        ) : null}
      </dl>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onCancel} disabled={isSubmitting} className="w-full sm:w-auto">
          Cancelar
        </Button>
        <Button
          variant="primary"
          onClick={() => void handleConfirm()}
          disabled={!canConfirm}
          className="w-full sm:w-auto sm:min-w-[160px]"
        >
          {isSubmitting ? (
            <Fragment>
              <ButtonSpinner />
              Confirmando…
            </Fragment>
          ) : (
            'Confirmar pagamento'
          )}
        </Button>
      </div>
    </div>
  );
};

export default PartnerCashPaymentForm;
