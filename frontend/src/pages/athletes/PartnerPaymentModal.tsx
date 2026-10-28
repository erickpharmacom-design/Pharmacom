import { useEffect, useState } from 'react';
import { Banknote, ChevronRight, Package } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import type { PartnerAgreementSummary } from '@/services/partnerPayments.service';
import PartnerProductPaymentForm from '@/pages/athletes/PartnerProductPaymentForm';
import PartnerCashPaymentForm from '@/pages/athletes/PartnerCashPaymentForm';
import { formatCurrency } from '@/utils/format';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';

type PaymentMode = 'choice' | 'products' | 'cash';

interface PartnerPaymentModalProps {
  open: boolean;
  partnerId: string;
  agreement: PartnerAgreementSummary;
  onClose: () => void;
  onSuccess: () => void;
}

const PartnerPaymentModal = ({ open, partnerId, agreement, onClose, onSuccess }: PartnerPaymentModalProps) => {
  const [mode, setMode] = useState<PaymentMode>('choice');

  useEffect(() => {
    if (open) setMode('choice');
  }, [open]);

  const title =
    mode === 'products' ? 'Pagamento em produtos' : mode === 'cash' ? 'Pagamento em dinheiro' : 'Registrar pagamento';

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={title}
      panelClassName={`w-[min(640px,96vw)] lg:w-[min(820px,94vw)] ${MODAL_BG}`}
    >
      {mode === 'choice' ? (
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">
            Saldo disponível deste acordo:{' '}
            <span className="font-semibold tabular-nums text-text-primary">{formatCurrency(agreement.remainingBalance)}</span>
          </p>

          <ul className={`px-4 ${GLASS_CARD}`} aria-label="Forma de pagamento">
            {(
              [
                { mode: 'products', icon: Package, title: 'Produtos', description: 'Pagar com produtos do estoque' },
                { mode: 'cash', icon: Banknote, title: 'Dinheiro', description: 'Pagar a partir de uma conta financeira' }
              ] as const
            ).map((option) => (
              <li key={option.mode} className="border-b border-white/[0.06] last:border-b-0">
                <button
                  type="button"
                  onClick={() => setMode(option.mode)}
                  className="group flex w-full items-center gap-3 py-3.5 text-left transition-colors hover:bg-white/[0.025]"
                >
                  <option.icon className="h-5 w-5 shrink-0 text-text-secondary transition-colors group-hover:text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-text-primary">{option.title}</span>
                    <span className="block text-[13px] text-text-secondary">{option.description}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-muted transition-colors group-hover:text-text-primary" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : mode === 'products' ? (
        <PartnerProductPaymentForm
          partnerId={partnerId}
          agreement={agreement}
          onBack={() => setMode('choice')}
          onCancel={onClose}
          onSuccess={onSuccess}
        />
      ) : (
        <PartnerCashPaymentForm
          partnerId={partnerId}
          agreement={agreement}
          onBack={() => setMode('choice')}
          onCancel={onClose}
          onSuccess={onSuccess}
        />
      )}
    </ModalShell>
  );
};

export default PartnerPaymentModal;
