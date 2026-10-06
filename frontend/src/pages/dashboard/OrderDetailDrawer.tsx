import { useState } from 'react';
import { Check, Copy, History, ShieldCheck, UserRoundCheck } from 'lucide-react';
import SideDrawer from '@/components/ui/SideDrawer';
import type { SaleOrderRecord } from '@/services/orders.service';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { PAYMENT_LABEL, getTrackingStatusInfo, formatDateOnly } from './orderFormatting';
import ClientOrdersSearchModal from './ClientOrdersSearchModal';

interface OrderDetailDrawerProps {
  order: SaleOrderRecord | null;
  onClose: () => void;
}

const OrderDetailDrawer = ({ order, onClose }: OrderDetailDrawerProps) => {
  const [copied, setCopied] = useState(false);
  const [otherOrdersPhone, setOtherOrdersPhone] = useState<string | null>(null);

  if (!order) return null;

  const hasAdditions = order.shipping_value > 0 || order.insurance_value > 0 || order.payment_fee_value > 0;
  const trackingInfo = order.order_tracking_status ? getTrackingStatusInfo(order.order_tracking_status) : null;

  const copyTracking = () => {
    if (!order.order_tracking_code) return;
    navigator.clipboard.writeText(order.order_tracking_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <SideDrawer open={Boolean(order)} onClose={onClose} title={`Pedido #${order.sale_order_id}`}>
      <div className="space-y-4">
        {/* Cliente */}
        <div>
          <div className="flex items-center gap-1.5">
            <p className="truncate text-[15px] font-semibold text-white">{order.client_name}</p>
            {order.include_insurance && (
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400/80" aria-label="Com seguro" />
            )}
          </div>
          <p className="mt-0.5 text-[12.5px] text-text-secondary/55">{formatPhoneBR(order.client_phone)}</p>
        </div>

        {/* Produtos */}
        {order.products.length > 0 && (
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">Produtos</p>
            <div className="mt-2.5 space-y-1.5">
              {order.products.map((product, index) => (
                <p key={index} className="text-[13px] leading-snug text-[#c4d6ec]">
                  {product.brand && <span>[ {product.brand} ] - </span>}
                  <span>{product.name}</span>
                  {product.quantity > 1 && (
                    <span className="ml-1.5 text-[11px] text-text-secondary/50">×{product.quantity}</span>
                  )}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Valores */}
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="min-w-0">
              <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">Total</p>
              <p className="mt-1 text-[13px] font-semibold tabular-nums text-white">
                {formatCurrency(order.subtotal)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">Desconto</p>
              <p
                className={`mt-1 text-[13px] font-semibold tabular-nums ${
                  order.discount > 0 ? 'text-violet-300' : 'text-text-secondary/35'
                }`}
              >
                {order.discount > 0 ? `− ${formatCurrency(order.discount)}` : formatCurrency(0)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
                Valor final
              </p>
              <p className="mt-1 text-[13px] font-bold tabular-nums text-primary">
                {formatCurrency(order.total_amount)}
              </p>
            </div>
          </div>
          {hasAdditions && (
            <div className="mt-2.5 space-y-0.5 border-t border-white/[0.05] pt-2.5 text-[11px] tabular-nums text-text-secondary/45">
              {order.shipping_value > 0 && <p>Frete: + {formatCurrency(order.shipping_value)}</p>}
              {order.insurance_value > 0 && <p>Seguro: + {formatCurrency(order.insurance_value)}</p>}
              {order.payment_fee_value > 0 && <p>Taxa de pagamento: + {formatCurrency(order.payment_fee_value)}</p>}
            </div>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.05] pt-2.5 text-[11.5px] text-text-secondary/55">
            <span>{order.paid_at ? formatDateOnly(order.paid_at) : '—'}</span>
            <span>{PAYMENT_LABEL[order.payment_type] ?? order.payment_type}</span>
          </div>
        </div>

        {/* Entrega / rastreio */}
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
            Entrega
          </p>
          <div className="mt-2.5">
            {order.order_tracking_code ? (
              <div className="flex items-center gap-1.5">
                <span className="truncate font-mono text-[12px] font-medium text-[#5a9ec8]">
                  {order.order_tracking_code}
                </span>
                <button
                  type="button"
                  onClick={copyTracking}
                  title="Copiar código"
                  className="shrink-0 text-[#3a6a8a] transition hover:text-[#8ac8f0] active:scale-95"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            ) : (
              <p className="text-[12.5px] text-text-secondary/50">
                {(order.shipping_value ?? 0) > 0 || order.order_tracking_status
                  ? 'Frete (Melhor Envio)'
                  : 'Entrega presencial'}
              </p>
            )}
            {trackingInfo && (
              <span
                className={`mt-1.5 inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${trackingInfo.style}`}
              >
                {trackingInfo.label}
              </span>
            )}
          </div>
          <div
            className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.05] pt-2.5"
            title={`Vendedor responsável: ${order.seller_name ?? 'Não informado'}`}
          >
            <UserRoundCheck className="h-3.5 w-3.5 shrink-0 text-sky-300/55" aria-hidden="true" />
            <span className="truncate text-[12px] font-medium text-sky-100/70">
              {order.seller_name ?? 'Não informado'}
            </span>
          </div>
        </div>

        {/* Histórico do cliente */}
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
            Histórico do cliente
          </p>
          <button
            type="button"
            onClick={() => setOtherOrdersPhone(order.client_phone)}
            className="mt-2.5 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-primary/80 underline decoration-primary/30 underline-offset-2 transition hover:text-primary"
          >
            <History className="h-3.5 w-3.5" />
            Ver pedidos anteriores deste cliente
          </button>
        </div>
      </div>

      {otherOrdersPhone && (
        <ClientOrdersSearchModal initialPhone={otherOrdersPhone} readOnly onClose={() => setOtherOrdersPhone(null)} />
      )}
    </SideDrawer>
  );
};

export default OrderDetailDrawer;
