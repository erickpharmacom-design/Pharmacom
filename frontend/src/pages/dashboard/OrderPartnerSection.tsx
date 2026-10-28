import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import Button from '@/components/ui/Button';
import PartnerTypeBadge from '@/components/ui/PartnerTypeBadge';
import {
  getSalePartnerLinkContext,
  type LinkSaleToPartnerResult,
  type SalePartnerLinkContext,
} from '@/services/athletes.service';
import LinkPartnerConfirmModal from './LinkPartnerConfirmModal';
import { getLinkReasonMessage } from './linkReasonMessages';
import type { LinkableOrderSummary } from './orderSummaryTypes';

interface OrderPartnerSectionProps {
  order: LinkableOrderSummary;
  clientPhone: string;
  onViewOtherOrders?: (clientPhone: string) => void;
}

const OrderPartnerSection = ({ order, clientPhone, onViewOtherOrders }: OrderPartnerSectionProps) => {
  const [context, setContext] = useState<SalePartnerLinkContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [linkModalMode, setLinkModalMode] = useState<'link' | 'override' | null>(null);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void getSalePartnerLinkContext(order.saleOrderId)
      .then((result) => {
        if (cancelled) return;
        setContext(result);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setContext(null);
        setError(
          loadError instanceof Error
            ? loadError.message
            : 'Não foi possível consultar o parceiro vinculado a esta venda.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [order.saleOrderId]);

  useEffect(() => {
    const cancel = load();
    return cancel;
  }, [load, reloadKey]);

  const handleLinked = (result: LinkSaleToPartnerResult) => {
    setLinkModalMode(null);
    toast.success(result.alreadyLinked ? 'Venda já estava vinculada' : 'Parceiro vinculado', {
      description: result.alreadyLinked
        ? 'Esta venda já possuía um parceiro de aquisição vinculado.'
        : `${result.partnerName ?? 'Parceiro'} vinculado a este pedido com sucesso.`,
    });
    setReloadKey((current) => current + 1);
  };

  return (
    <div>
      <h4 className="text-[13px] text-text-secondary">Parceiro de aquisição</h4>

      {loading ? (
        <div className="mt-3 space-y-2" aria-busy="true">
          <div className="h-3.5 w-32 animate-pulse rounded bg-white/[0.07]" />
          <div className="h-3 w-24 animate-pulse rounded bg-white/[0.05]" />
        </div>
      ) : error ? (
        <div className="mt-3 flex flex-col items-start gap-2">
          <p className="text-sm text-danger">{error}</p>
          <Button variant="ghost" size="sm" className="-ml-3" onClick={() => setReloadKey((current) => current + 1)}>
            <RefreshCw className="h-3.5 w-3.5" />
            Tentar novamente
          </Button>
        </div>
      ) : !context ? null : context.alreadyLinked ? (
        <div className="mt-3 flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[15px] font-medium text-text-primary">
                {context.partner?.name ?? 'Parceiro'}
              </p>
              {context.partner && <PartnerTypeBadge profileType={context.partner.profileType} />}
            </div>
            <p className="mt-0.5 text-[13px] text-text-secondary">
              {context.attribution?.source === 'manual'
                ? 'Vinculado manualmente'
                : context.attribution?.source
                  ? `Origem: ${context.attribution.source}`
                  : 'Vínculo confirmado'}
            </p>
          </div>
        </div>
      ) : (
        <>
          {context.canLink ? (
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-text-secondary">Nenhum parceiro vinculado</p>
              <Button variant="primary" size="sm" className="w-full sm:w-auto" onClick={() => setLinkModalMode('link')}>
                <UserPlus className="h-3.5 w-3.5" />
                Vincular parceiro
              </Button>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-text-secondary">
                {getLinkReasonMessage(context.reason, {
                  previousAcquisitionSaleOrderId: context.previousAcquisitionSaleOrderId,
                })}
              </p>
              <Button variant="secondary" size="sm" className="w-full text-warn sm:w-auto" onClick={() => setLinkModalMode('override')}>
                <ShieldAlert className="h-3.5 w-3.5" />
                Forçar vínculo manual
              </Button>
            </div>
          )}

          {onViewOtherOrders && (
            <button
              type="button"
              onClick={() => onViewOtherOrders(clientPhone)}
              className="mt-3 block text-[13px] font-medium text-primary hover:underline"
            >
              Ver outros pedidos deste cliente
            </button>
          )}
        </>
      )}

      {linkModalMode && context && (
        <LinkPartnerConfirmModal
          order={order}
          eligiblePartners={context.eligiblePartners}
          overrideMode={linkModalMode === 'override'}
          onClose={() => setLinkModalMode(null)}
          onLinked={handleLinked}
        />
      )}
    </div>
  );
};

export default OrderPartnerSection;
