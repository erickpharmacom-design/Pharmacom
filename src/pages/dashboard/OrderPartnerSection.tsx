import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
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
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
        Parceiro de aquisição
      </p>

      {loading ? (
        <div className="mt-3 space-y-2">
          <div className="h-3.5 w-32 animate-pulse rounded-full bg-white/[0.07]" />
          <div className="h-3 w-24 animate-pulse rounded-full bg-white/[0.05]" />
        </div>
      ) : error ? (
        <div className="mt-3 flex flex-col items-start gap-2">
          <p className="text-[12.5px] text-rose-200/70">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-[11px] font-medium text-text-secondary/60 transition hover:border-white/[0.15] hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            Tentar novamente
          </button>
        </div>
      ) : !context ? null : context.alreadyLinked ? (
        <div className="mt-3 flex items-start gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-300/80">
            <ShieldCheck className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[13px] font-semibold text-white/90">
                {context.partner?.name ?? 'Parceiro'}
              </p>
              {context.partner && <PartnerTypeBadge profileType={context.partner.profileType} />}
            </div>
            <p className="mt-0.5 text-[11px] text-text-secondary/50">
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
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-text-secondary/50">Nenhum parceiro vinculado</p>
              <button
                type="button"
                onClick={() => setLinkModalMode('link')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 px-3 py-1.5 text-[12px] font-semibold text-primary transition hover:bg-primary/10"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Vincular parceiro
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              <p className="text-[12.5px] text-text-secondary/50">
                {getLinkReasonMessage(context.reason, {
                  previousAcquisitionSaleOrderId: context.previousAcquisitionSaleOrderId,
                })}
              </p>
              <button
                type="button"
                onClick={() => setLinkModalMode('override')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 px-3 py-1.5 text-[12px] font-semibold text-amber-200/90 transition hover:bg-amber-500/10"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Forçar vínculo manual
              </button>
            </div>
          )}

          {onViewOtherOrders && (
            <button
              type="button"
              onClick={() => onViewOtherOrders(clientPhone)}
              className="mt-3 text-[11px] font-medium text-primary/80 underline decoration-primary/30 underline-offset-2 transition hover:text-primary"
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
