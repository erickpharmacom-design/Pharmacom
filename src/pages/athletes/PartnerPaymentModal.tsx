import { useEffect, useState } from 'react';
import { Banknote, Package } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import type { PartnerAgreementSummary } from '@/services/partnerPayments.service';
import PartnerProductPaymentForm from '@/pages/athletes/PartnerProductPaymentForm';
import PartnerCashPaymentForm from '@/pages/athletes/PartnerCashPaymentForm';
import { formatCurrency } from '@/utils/format';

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
      panelClassName="w-[min(640px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
    >
      {mode === 'choice' ? (
        <div className="space-y-4">
          <p className="text-sm text-[#9fb2ca]">
            Saldo disponível deste acordo:{' '}
            <span className="font-semibold text-white">{formatCurrency(agreement.remainingBalance)}</span>
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode('products')}
              className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center transition-colors hover:border-primary/60 hover:bg-primary/10"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                <Package className="h-6 w-6" />
              </span>
              <span className="text-sm font-semibold text-[#eef5ff]">Produtos</span>
              <span className="text-xs text-[#8fa0b8]">Pagar com produtos do estoque</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('cash')}
              className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center transition-colors hover:border-primary/60 hover:bg-primary/10"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                <Banknote className="h-6 w-6" />
              </span>
              <span className="text-sm font-semibold text-[#eef5ff]">Dinheiro</span>
              <span className="text-xs text-[#8fa0b8]">Pagar a partir de uma conta financeira</span>
            </button>
          </div>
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
