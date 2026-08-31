import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, Package, ReceiptText } from 'lucide-react';
import SideDrawer from '@/components/ui/SideDrawer';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import PartnerTypeBadge from '@/components/ui/PartnerTypeBadge';
import type { Athlete } from '@/services/athletes.service';
import {
  getPartnerFinancialSummary,
  getPartnerPaymentHistory,
  type PartnerAgreementSummary,
  type PartnerPaymentHistoryItem
} from '@/services/partnerPayments.service';
import { formatCurrency, formatDateBR } from '@/utils/format';
import PartnerPaymentModal from '@/pages/athletes/PartnerPaymentModal';

interface PartnerFinancialDrawerProps {
  partner: Athlete | null;
  onClose: () => void;
}

const AGREEMENT_STATUS_META: Record<string, { label: string; className: string }> = {
  active: { label: 'Ativo', className: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' },
  completed: { label: 'Concluído', className: 'border-white/15 bg-white/[0.04] text-[#b9c8d8]' }
};

const getAgreementStatusMeta = (status: string) =>
  AGREEMENT_STATUS_META[status] ?? { label: status, className: 'border-white/15 bg-white/[0.04] text-[#b9c8d8]' };

const pulseClass = 'animate-pulse rounded-xl bg-white/[0.06]';

const pickDefaultAgreement = (agreements: PartnerAgreementSummary[]): PartnerAgreementSummary | null => {
  if (!agreements.length) return null;

  const activeWithBalance = agreements.find((a) => a.status === 'active' && a.remainingBalance > 0);
  if (activeWithBalance) return activeWithBalance;

  const sorted = [...agreements].sort((a, b) => {
    const left = a.createdAt ?? a.startsAt ?? '';
    const right = b.createdAt ?? b.startsAt ?? '';
    return right.localeCompare(left);
  });

  return sorted[0];
};

const PartnerFinancialDrawer = ({ partner, onClose }: PartnerFinancialDrawerProps) => {
  const [agreements, setAgreements] = useState<PartnerAgreementSummary[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [selectedAgreementId, setSelectedAgreementId] = useState<string | null>(null);

  const [history, setHistory] = useState<PartnerPaymentHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

  const fetchSummary = useCallback(async (partnerId: string) => {
    setSummaryLoading(true);
    setSummaryError(null);

    try {
      const result = await getPartnerFinancialSummary(partnerId);
      setAgreements(result.agreements);
      setSelectedAgreementId((current) => {
        if (current && result.agreements.some((a) => a.agreementId === current)) return current;
        return pickDefaultAgreement(result.agreements)?.agreementId ?? null;
      });
    } catch (error) {
      setSummaryError(error instanceof Error ? error.message : 'Falha ao carregar o resumo financeiro.');
      setAgreements([]);
      setSelectedAgreementId(null);
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const fetchHistory = useCallback(async (partnerId: string, agreementId: string) => {
    setHistoryLoading(true);
    setHistoryError(null);

    try {
      const payments = await getPartnerPaymentHistory(partnerId, agreementId);
      setHistory(payments);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Falha ao carregar o histórico de pagamentos.');
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!partner) return;
    setAgreements([]);
    setSelectedAgreementId(null);
    setHistory([]);
    setSummaryError(null);
    setHistoryError(null);
    void fetchSummary(partner.id);
  }, [partner, fetchSummary]);

  useEffect(() => {
    if (!partner || !selectedAgreementId) {
      setHistory([]);
      return;
    }
    void fetchHistory(partner.id, selectedAgreementId);
  }, [partner, selectedAgreementId, fetchHistory]);

  const selectedAgreement = useMemo(
    () => agreements.find((a) => a.agreementId === selectedAgreementId) ?? null,
    [agreements, selectedAgreementId]
  );

  const agreementOptions: SelectDropdownOption[] = useMemo(
    () =>
      agreements.map((agreement) => ({
        value: agreement.agreementId,
        label: `${formatCurrency(agreement.totalAmount)} · ${getAgreementStatusMeta(agreement.status).label}`
      })),
    [agreements]
  );

  const canRegisterPayment =
    Boolean(selectedAgreement) && selectedAgreement?.status === 'active' && (selectedAgreement?.remainingBalance ?? 0) > 0;

  const handlePaymentSuccess = () => {
    if (!partner || !selectedAgreementId) return;
    void fetchSummary(partner.id);
    void fetchHistory(partner.id, selectedAgreementId);
  };

  return (
    <Fragment>
      <SideDrawer open={Boolean(partner)} onClose={onClose} title={partner?.name}>
        {partner ? (
          <div className="space-y-6">
            <PartnerTypeBadge profileType={partner.profileType} />

            {summaryLoading ? (
              <div className="space-y-3">
                <div className={`${pulseClass} h-24 w-full`} />
                <div className={`${pulseClass} h-10 w-full`} />
              </div>
            ) : summaryError ? (
              <div className="space-y-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                <p>{summaryError}</p>
                <button
                  type="button"
                  onClick={() => void fetchSummary(partner.id)}
                  className="text-xs font-semibold underline underline-offset-2 hover:text-white"
                >
                  Tentar novamente
                </button>
              </div>
            ) : !agreements.length ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-10 text-center">
                <ReceiptText className="h-6 w-6 text-primary" />
                <p className="text-sm font-semibold text-[#eef5ff]">Nenhum acordo cadastrado</p>
                <p className="text-xs text-[#8fa0b8]">Este parceiro ainda não possui acordos financeiros.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {agreements.length > 1 ? (
                  <SelectDropdown
                    value={selectedAgreementId ?? ''}
                    options={agreementOptions}
                    placeholder="Selecione o acordo"
                    ariaLabel="Selecionar acordo"
                    onChange={setSelectedAgreementId}
                  />
                ) : null}

                {selectedAgreement ? (
                  <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#8fa0b8]">
                          Valor acordado
                        </p>
                        <p className="text-2xl font-semibold text-white">
                          {formatCurrency(selectedAgreement.totalAmount)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          getAgreementStatusMeta(selectedAgreement.status).className
                        }`}
                      >
                        {getAgreementStatusMeta(selectedAgreement.status).label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <p className="text-xs text-[#8fa0b8]">Pago</p>
                        <p className="font-medium text-emerald-200">{formatCurrency(selectedAgreement.totalPaid)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-[#8fa0b8]">Saldo restante</p>
                        <p className="font-medium text-[#eef5ff]">
                          {formatCurrency(selectedAgreement.remainingBalance)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-3 text-xs text-[#9fb2ca]">
                      <span className="inline-flex items-center gap-1.5">
                        <Package className="h-3.5 w-3.5" />
                        Produtos {formatCurrency(selectedAgreement.paidInProducts)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Banknote className="h-3.5 w-3.5" />
                        Dinheiro {formatCurrency(selectedAgreement.paidInCash)}
                      </span>
                    </div>

                    {canRegisterPayment ? (
                      <button
                        type="button"
                        onClick={() => setIsPaymentModalOpen(true)}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark"
                      >
                        Registrar pagamento
                      </button>
                    ) : (
                      <p className="text-center text-xs text-[#8fa0b8]">
                        {selectedAgreement.status !== 'active'
                          ? 'Este acordo não está ativo para receber novos pagamentos.'
                          : 'Este acordo não possui saldo pendente.'}
                      </p>
                    )}
                  </div>
                ) : null}

                <div className="space-y-3">
                  <h4 className="text-sm font-semibold text-[#eef5ff]">Histórico</h4>

                  {historyLoading ? (
                    <div className="space-y-2">
                      <div className={`${pulseClass} h-16 w-full`} />
                      <div className={`${pulseClass} h-16 w-full`} />
                    </div>
                  ) : historyError ? (
                    <div className="space-y-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                      <p>{historyError}</p>
                      <button
                        type="button"
                        onClick={() => selectedAgreementId && void fetchHistory(partner.id, selectedAgreementId)}
                        className="text-xs font-semibold underline underline-offset-2 hover:text-white"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  ) : !history.length ? (
                    <p className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-6 text-center text-sm text-[#8fa0b8]">
                      Nenhum pagamento registrado para este acordo.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {history.map((payment) => (
                        <div
                          key={payment.paymentId}
                          className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2">
                              {payment.paymentType === 'product' ? (
                                <Package className="h-4 w-4 text-primary" />
                              ) : (
                                <Banknote className="h-4 w-4 text-primary" />
                              )}
                              <span className="text-sm font-medium text-[#eef5ff]">
                                {payment.paymentType === 'product' ? 'Pagamento em produtos' : 'Pagamento em dinheiro'}
                              </span>
                            </div>
                            <span className="text-sm font-semibold text-[#eef5ff]">
                              {formatCurrency(payment.amount)}
                            </span>
                          </div>

                          <p className="mt-1 text-xs text-[#8fa0b8]">
                            {formatDateBR(payment.occurredAt ?? payment.createdAt)}
                          </p>

                          {payment.paymentType === 'product' && payment.product ? (
                            <ul className="mt-2 space-y-1 text-xs text-[#9fb2ca]">
                              {payment.product.items.map((item) => (
                                <li key={item.itemId}>
                                  {item.productName} × {item.quantity} — {formatCurrency(item.totalCost)}
                                </li>
                              ))}
                            </ul>
                          ) : null}

                          {payment.paymentType === 'cash' && payment.cash ? (
                            <div className="mt-2 space-y-0.5 text-xs text-[#9fb2ca]">
                              <p>Conta: {payment.cash.accountName}</p>
                              {payment.cash.description ? <p>{payment.cash.description}</p> : null}
                            </div>
                          ) : null}

                          {payment.notes ? <p className="mt-2 text-xs italic text-[#8fa0b8]">{payment.notes}</p> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </SideDrawer>

      {partner && selectedAgreement ? (
        <PartnerPaymentModal
          open={isPaymentModalOpen}
          partnerId={partner.id}
          agreement={selectedAgreement}
          onClose={() => setIsPaymentModalOpen(false)}
          onSuccess={() => {
            setIsPaymentModalOpen(false);
            handlePaymentSuccess();
          }}
        />
      ) : null}
    </Fragment>
  );
};

export default PartnerFinancialDrawer;
