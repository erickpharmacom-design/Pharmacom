import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Banknote, Package } from 'lucide-react';
import SideDrawer from '@/components/ui/SideDrawer';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import Button from '@/components/ui/Button';
import { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import type { Athlete } from '@/services/athletes.service';
import {
  getPartnerFinancialSummary,
  getPartnerPaymentHistory,
  selectCurrentPartnerAgreement,
  type PartnerAgreementSummary,
  type PartnerPaymentHistoryItem
} from '@/services/partnerPayments.service';
import { formatCurrency, formatDateBR } from '@/utils/format';
import PartnerPaymentModal from '@/pages/athletes/PartnerPaymentModal';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';

interface PartnerFinancialDrawerProps {
  partner: Athlete | null;
  onClose: () => void;
}

const AGREEMENT_STATUS_META: Record<string, { label: string; className: string; dotClassName: string }> = {
  active: { label: 'Ativo', className: 'text-ok', dotClassName: 'bg-ok' },
  completed: { label: 'Concluído', className: 'text-text-secondary', dotClassName: 'bg-text-muted' }
};

const getAgreementStatusMeta = (status: string) =>
  AGREEMENT_STATUS_META[status] ?? { label: status, className: 'text-text-secondary', dotClassName: 'bg-text-muted' };

// Status como texto colorido com ponto (sem borda, sem fundo).
const AgreementStatusText = ({ status }: { status: string }) => {
  const meta = getAgreementStatusMeta(status);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 text-[13px] ${meta.className}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClassName}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
};

const pulseClass = 'animate-pulse rounded-lg bg-white/[0.05]';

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
        return selectCurrentPartnerAgreement(result.agreements)?.agreementId ?? null;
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
      <SideDrawer open={Boolean(partner)} onClose={onClose} title={partner?.name} panelClassName={`lg:max-w-2xl ${MODAL_BG}`}>
        {partner ? (
          <div className="space-y-6">
            <p className="text-[13px] text-text-secondary">{getPartnerTypeLabel(partner.profileType)}</p>

            {summaryLoading ? (
              <div className="space-y-3">
                <div className={`${pulseClass} h-24 w-full`} />
                <div className={`${pulseClass} h-10 w-full`} />
              </div>
            ) : summaryError ? (
              <div className="space-y-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                <p>{summaryError}</p>
                <button
                  type="button"
                  onClick={() => void fetchSummary(partner.id)}
                  className="text-[13px] font-medium underline underline-offset-2 hover:text-text-primary"
                >
                  Tentar novamente
                </button>
              </div>
            ) : !agreements.length ? (
              <div className={`py-10 text-center ${GLASS_CARD}`}>
                <p className="text-[15px] font-medium text-text-primary">Nenhum acordo cadastrado</p>
                <p className="mt-1 text-sm text-text-secondary">Este parceiro ainda não possui acordos financeiros.</p>
              </div>
            ) : (
              <div className="space-y-8">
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
                  <section className="space-y-5" aria-label="Resumo do acordo">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13px] text-text-secondary">Valor acordado</p>
                        <p className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
                          {formatCurrency(selectedAgreement.totalAmount)}
                        </p>
                      </div>
                      <AgreementStatusText status={selectedAgreement.status} />
                    </div>

                    <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
                      <div className="min-w-0">
                        <dt className="text-[13px] text-text-secondary">Pago</dt>
                        <dd className="mt-0.5 text-[15px] font-medium tabular-nums text-ok">
                          {formatCurrency(selectedAgreement.totalPaid)}
                        </dd>
                      </div>
                      <div className="min-w-0 border-l border-white/[0.06] pl-6">
                        <dt className="text-[13px] text-text-secondary">Saldo restante</dt>
                        <dd className="mt-0.5 text-[15px] font-medium tabular-nums text-text-primary">
                          {formatCurrency(selectedAgreement.remainingBalance)}
                        </dd>
                      </div>
                    </dl>

                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-text-secondary">
                      <span className="inline-flex items-center gap-1.5">
                        <Package className="h-3.5 w-3.5 text-text-muted" />
                        Produtos <span className="tabular-nums text-text-primary">{formatCurrency(selectedAgreement.paidInProducts)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Banknote className="h-3.5 w-3.5 text-text-muted" />
                        Dinheiro <span className="tabular-nums text-text-primary">{formatCurrency(selectedAgreement.paidInCash)}</span>
                      </span>
                    </p>

                    {canRegisterPayment ? (
                      <Button variant="primary" onClick={() => setIsPaymentModalOpen(true)} className="w-full">
                        Registrar pagamento
                      </Button>
                    ) : (
                      <p className="text-[13px] text-text-muted">
                        {selectedAgreement.status !== 'active'
                          ? 'Este acordo não está ativo para receber novos pagamentos.'
                          : 'Este acordo não possui saldo pendente.'}
                      </p>
                    )}
                  </section>
                ) : null}

                <section className="space-y-2" aria-label="Histórico de pagamentos">
                  <h4 className="text-[15px] font-semibold text-text-primary">Histórico</h4>

                  {historyLoading ? (
                    <div className="space-y-2">
                      <div className={`${pulseClass} h-14 w-full`} />
                      <div className={`${pulseClass} h-14 w-full`} />
                    </div>
                  ) : historyError ? (
                    <div className="space-y-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                      <p>{historyError}</p>
                      <button
                        type="button"
                        onClick={() => selectedAgreementId && void fetchHistory(partner.id, selectedAgreementId)}
                        className="text-[13px] font-medium underline underline-offset-2 hover:text-text-primary"
                      >
                        Tentar novamente
                      </button>
                    </div>
                  ) : !history.length ? (
                    <p className={`px-4 py-6 text-sm text-text-secondary ${GLASS_CARD}`}>
                      Nenhum pagamento registrado para este acordo.
                    </p>
                  ) : (
                    <ul className={`px-4 ${GLASS_CARD}`}>
                      {history.map((payment) => (
                        <li key={payment.paymentId} className="border-b border-white/[0.06] py-3.5 last:border-b-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-2.5">
                              {payment.paymentType === 'product' ? (
                                <Package className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                              ) : (
                                <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                              )}
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-text-primary">
                                  {payment.paymentType === 'product' ? 'Pagamento em produtos' : 'Pagamento em dinheiro'}
                                </p>
                                <p className="text-[13px] tabular-nums text-text-secondary">
                                  {formatDateBR(payment.occurredAt ?? payment.createdAt)}
                                </p>
                              </div>
                            </div>
                            <span className="shrink-0 text-sm font-medium tabular-nums text-text-primary">
                              {formatCurrency(payment.amount)}
                            </span>
                          </div>

                          {payment.paymentType === 'product' && payment.product ? (
                            <ul className="mt-2 space-y-0.5 pl-[26px] text-[13px] text-text-secondary">
                              {payment.product.items.map((item) => (
                                <li key={item.itemId} className="flex justify-between gap-3">
                                  <span className="min-w-0">
                                    {item.productName} × <span className="tabular-nums">{item.quantity}</span>
                                  </span>
                                  <span className="shrink-0 tabular-nums">{formatCurrency(item.totalCost)}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}

                          {payment.paymentType === 'cash' && payment.cash ? (
                            <div className="mt-2 space-y-0.5 pl-[26px] text-[13px] text-text-secondary">
                              <p>Conta: {payment.cash.accountName}</p>
                              {payment.cash.description ? <p>{payment.cash.description}</p> : null}
                            </div>
                          ) : null}

                          {payment.notes ? (
                            <p className="mt-2 pl-[26px] text-[13px] text-text-muted">{payment.notes}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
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
