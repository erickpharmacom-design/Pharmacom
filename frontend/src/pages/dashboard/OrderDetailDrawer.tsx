import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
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

// Cor do status de rastreio a partir do estilo antigo (só texto + ponto, sem caixa).
const trackingTone = (style: string) => {
  if (style.includes('emerald')) return { text: 'text-ok', dot: 'bg-ok' };
  if (style.includes('rose')) return { text: 'text-danger', dot: 'bg-danger' };
  if (/amber|yellow|orange/.test(style)) return { text: 'text-warn', dot: 'bg-warn' };
  if (/blue|sky|violet/.test(style)) return { text: 'text-primary', dot: 'bg-primary' };
  return { text: 'text-text-secondary', dot: 'bg-text-muted' };
};

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="py-5">
    <h4 className="text-[13px] text-text-secondary">{title}</h4>
    <div className="mt-2.5">{children}</div>
  </section>
);

const ValueRow = ({ label, value, strong = false, muted = false }: { label: string; value: string; strong?: boolean; muted?: boolean }) => (
  <div className="flex items-baseline justify-between gap-4 py-1">
    <dt className={clsx('text-sm', strong ? 'font-medium text-text-primary' : 'text-text-secondary')}>{label}</dt>
    <dd
      className={clsx(
        'tabular-nums',
        strong ? 'text-[17px] font-semibold text-text-primary' : muted ? 'text-sm text-text-muted' : 'text-sm text-text-primary'
      )}
    >
      {value}
    </dd>
  </div>
);

const OrderDetailDrawer = ({ order, onClose }: OrderDetailDrawerProps) => {
  const [copied, setCopied] = useState(false);
  const [otherOrdersPhone, setOtherOrdersPhone] = useState<string | null>(null);

  if (!order) return null;

  const trackingInfo = order.order_tracking_status ? getTrackingStatusInfo(order.order_tracking_status) : null;
  const tone = trackingInfo ? trackingTone(trackingInfo.style) : null;

  const copyTracking = () => {
    if (!order.order_tracking_code) return;
    navigator.clipboard.writeText(order.order_tracking_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <SideDrawer open={Boolean(order)} onClose={onClose} title={`Pedido #${order.sale_order_id}`}>
      <div className="divide-y divide-line">
        {/* Cliente */}
        <div className="pb-5">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="truncate text-lg font-semibold text-text-primary">{order.client_name}</p>
            {order.include_insurance && (
              <ShieldCheck className="h-4 w-4 shrink-0 text-ok" aria-label="Com seguro" />
            )}
          </div>
          <p className="mt-0.5 text-sm tabular-nums text-text-secondary">{formatPhoneBR(order.client_phone)}</p>
          <p className="mt-1 text-[13px] tabular-nums text-text-muted">
            {order.paid_at ? formatDateOnly(order.paid_at) : '—'} · {PAYMENT_LABEL[order.payment_type] ?? order.payment_type}
          </p>
        </div>

        {/* Produtos */}
        {order.products.length > 0 && (
          <Section title="Produtos">
            <ul>
              {order.products.map((product, index) => (
                <li key={index} className="flex items-baseline justify-between gap-3 py-1 text-sm">
                  <span className="min-w-0 text-text-primary">
                    {product.brand && <span className="text-text-muted">{product.brand} · </span>}
                    {product.name}
                  </span>
                  {product.quantity > 1 && (
                    <span className="shrink-0 tabular-nums text-text-secondary">×{product.quantity}</span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Valores */}
        <Section title="Valores">
          <dl>
            <ValueRow label="Total" value={formatCurrency(order.subtotal)} />
            <ValueRow
              label="Desconto"
              value={order.discount > 0 ? `− ${formatCurrency(order.discount)}` : formatCurrency(0)}
              muted={order.discount <= 0}
            />
            {order.shipping_value > 0 && <ValueRow label="Frete" value={`+ ${formatCurrency(order.shipping_value)}`} />}
            {order.insurance_value > 0 && <ValueRow label="Seguro" value={`+ ${formatCurrency(order.insurance_value)}`} />}
            {order.payment_fee_value > 0 && (
              <ValueRow label="Taxa de pagamento" value={`+ ${formatCurrency(order.payment_fee_value)}`} />
            )}
            <div className="mt-2 border-t border-line pt-2">
              <ValueRow label="Valor final" value={formatCurrency(order.total_amount)} strong />
            </div>
          </dl>
        </Section>

        {/* Entrega / rastreio */}
        <Section title="Entrega">
          <div className="space-y-2">
            {order.order_tracking_code ? (
              <div className="flex min-w-0 items-center gap-1">
                <span className="truncate font-mono text-sm text-text-primary">{order.order_tracking_code}</span>
                <button
                  type="button"
                  onClick={copyTracking}
                  title="Copiar código"
                  aria-label="Copiar código de rastreio"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
                >
                  {copied ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
            ) : (
              <p className="text-sm text-text-primary">
                {(order.shipping_value ?? 0) > 0 || order.order_tracking_status
                  ? 'Frete (Melhor Envio)'
                  : 'Entrega presencial'}
              </p>
            )}
            {trackingInfo && tone && (
              <span className={clsx('inline-flex items-center gap-1.5 text-[13px]', tone.text)}>
                <span className={clsx('h-1.5 w-1.5 rounded-full', tone.dot)} aria-hidden="true" />
                {trackingInfo.label}
              </span>
            )}
            <p
              className="flex min-w-0 items-center gap-1.5 text-sm text-text-secondary"
              title={`Vendedor responsável: ${order.seller_name ?? 'Não informado'}`}
            >
              <UserRoundCheck className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
              <span className="truncate">Vendedor: <span className="text-text-primary">{order.seller_name ?? 'Não informado'}</span></span>
            </p>
          </div>
        </Section>

        {/* Histórico do cliente */}
        <Section title="Histórico do cliente">
          <button
            type="button"
            onClick={() => setOtherOrdersPhone(order.client_phone)}
            className="-ml-3 inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
          >
            <History className="h-4 w-4" />
            Ver pedidos anteriores deste cliente
          </button>
        </Section>
      </div>

      {otherOrdersPhone && (
        <ClientOrdersSearchModal initialPhone={otherOrdersPhone} readOnly onClose={() => setOtherOrdersPhone(null)} />
      )}
    </SideDrawer>
  );
};

export default OrderDetailDrawer;
