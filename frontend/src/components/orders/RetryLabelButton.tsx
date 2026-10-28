import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { RotateCw } from 'lucide-react';
import { toast } from 'sonner';
import { canRetryLabel, retryLabel, type SaleOrderRecord } from '@/services/orders.service';

interface RetryLabelButtonProps {
  order: SaleOrderRecord;
  className: string;
}

/** Reenvia ao Melhor Envio a etiqueta de um pedido pago que ficou sem rastreio. */
const RetryLabelButton = ({ order, className }: RetryLabelButtonProps) => {
  const [sending, setSending] = useState(false);
  if (!canRetryLabel(order)) return null;

  const handleClick = async (event: ReactMouseEvent) => {
    event.stopPropagation();
    if (sending) return;
    setSending(true);
    try {
      const result = await retryLabel(order.sale_order_id);
      toast.success(result.message, {
        description: result.lastError
          ? `Falha anterior: ${result.lastError}`
          : 'O rastreio aparece aqui assim que a etiqueta for gerada.',
      });
    } catch (caught) {
      toast.error('Não foi possível reenviar', {
        description: caught instanceof Error ? caught.message : 'Tente novamente em instantes.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <button
      type="button"
      onClick={(event) => void handleClick(event)}
      disabled={sending}
      title="Reenviar ao Melhor Envio"
      aria-label="Reenviar etiqueta ao Melhor Envio"
      className={className}
    >
      <RotateCw className={`h-3.5 w-3.5 ${sending ? 'animate-spin' : ''}`} />
    </button>
  );
};

export default RetryLabelButton;
