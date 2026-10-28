import { useEffect, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check, CheckCircle2, ChevronDown, Copy, Package, RefreshCw, ShieldCheck } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import ImagePreview from '@/components/ui/ImagePreview';
import type { SaleOrderRecord } from '@/services/orders.service';
import { getClientSaleOrders, type ClientSaleOrderSummary } from '@/services/athletes.service';
import { GLASS_CARD, GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { PAYMENT_LABEL, formatDateOnly, getTrackingStatusInfo } from '@/pages/dashboard/orderFormatting';

interface OrderDetailModalProps {
  order: SaleOrderRecord | null;
  onClose: () => void;
}

const PAYMENT_STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Pago', cls: 'bg-ok/10 text-ok' },
  pending: { label: 'Aguardando pagamento', cls: 'bg-warn/10 text-warn' },
  cancelled: { label: 'Cancelado', cls: 'bg-danger/10 text-danger' },
  canceled: { label: 'Cancelado', cls: 'bg-danger/10 text-danger' }
};

const paymentStatus = (status: string) =>
  PAYMENT_STATUS[status?.toLowerCase()] ?? { label: status || 'Sem status', cls: 'bg-white/[0.06] text-text-secondary' };

// "28 de outubro de 2026 · 14:32" (sem hora quando a data vem só com o dia).
const formatOrderDateTime = (iso: string | null) => {
  if (!iso) return '—';
  const hasTime = iso.includes('T') || /\d{2}:\d{2}/.test(iso);
  const date = hasTime ? new Date(iso) : new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  if (!hasTime) return day;
  const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(date);
  return `${day} · ${time}`;
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const Eyebrow = ({ children }: { children: ReactNode }) => (
  <p className="text-[11px] font-medium uppercase tracking-wide text-text-muted">{children}</p>
);

const Pill = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium', className)}>
    {children}
  </span>
);

const SummaryRow = ({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) => (
  <div className="flex items-baseline justify-between gap-4 py-1.5">
    <dt className="text-sm text-text-secondary">{label}</dt>
    <dd className={clsx('text-sm tabular-nums', muted ? 'text-text-muted' : 'text-text-primary')}>{value}</dd>
  </div>
);

// ─── Histórico do cliente ─────────────────────────────────────────────────────

const ClientHistory = ({ order }: { order: SaleOrderRecord }) => {
  const [orders, setOrders] = useState<ClientSaleOrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const digits = order.client_phone.replace(/\D/g, '');
    if (!digits) {
      setLoading(false);
      setError('Telefone do cliente não informado.');
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    getClientSaleOrders(digits)
      .then((result) => active && setOrders(result.filter((item) => item.isPaid)))
      .catch((loadError) => {
        if (!active) return;
        setOrders([]);
        setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar o histórico.');
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [order.client_phone, reloadKey]);

  const totalSpent = orders.reduce((sum, item) => sum + item.amount, 0);
  const avgTicket = orders.length ? totalSpent / orders.length : 0;
  const currentId = String(order.sale_order_id);

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className={clsx('space-y-4 p-4 sm:p-5', GLASS_CARD)} aria-label={`Histórico de ${order.client_name}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Histórico de {order.client_name}</h3>
          <p className="mt-0.5 text-[13px] text-text-secondary">Resumo do relacionamento comercial</p>
        </div>
        {!loading && !error && orders.length > 1 && (
          <Pill className="bg-white/[0.06] text-text-secondary">Cliente recorrente</Pill>
        )}
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Carregando histórico">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="h-[74px] animate-pulse rounded-xl bg-white/[0.04]" />
            ))}
          </div>
          <div className="h-16 animate-pulse rounded-xl bg-white/[0.03]" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-1.5 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Tentar novamente
          </button>
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: 'Compras', value: String(orders.length) },
              { label: 'Total gasto', value: formatCurrency(totalSpent) },
              { label: 'Ticket médio', value: formatCurrency(avgTicket) }
            ].map((kpi) => (
              <div key={kpi.label} className="min-w-0 rounded-xl bg-background/70 px-3 py-3 sm:px-4">
                <dt className="text-[12.5px] text-text-secondary">{kpi.label}</dt>
                <dd className="mt-1 truncate text-[15px] font-semibold tabular-nums text-text-primary sm:text-lg">{kpi.value}</dd>
              </div>
            ))}
          </dl>

          {orders.length === 0 ? (
            <p className="py-4 text-center text-sm text-text-secondary">Nenhuma compra paga encontrada para este cliente.</p>
          ) : (
            <ul className="max-h-[360px] space-y-2 overflow-y-auto [scrollbar-width:thin]">
              {orders.map((item) => {
                const isOpen = expanded.has(item.saleOrderId);
                const isCurrent = item.saleOrderId === currentId;
                const date = item.soldAt ?? item.createdAt;
                const productsCount = item.productsCount || item.products.length;
                return (
                  <li key={item.saleOrderId} className={clsx('rounded-xl border', isCurrent ? 'border-primary/30 bg-primary/[0.04]' : 'border-white/[0.06]')}>
                    <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-[15px] font-medium text-text-primary">
                          Pedido #{item.saleOrderId}
                          {isCurrent && <span className="text-[12px] font-normal text-primary">este pedido</span>}
                        </p>
                        <p className="mt-0.5 text-[13px] tabular-nums text-text-secondary">
                          {date ? formatDateOnly(date) : '—'} · {plural(productsCount, 'produto', 'produtos')}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <p className="text-[15px] font-semibold tabular-nums text-text-primary">{formatCurrency(item.amount)}</p>
                        <Pill className="bg-ok/10 text-ok">Pago</Pill>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggle(item.saleOrderId)}
                      aria-expanded={isOpen}
                      className={clsx(
                        'mt-3 flex w-full items-center justify-between gap-3 border-t px-4 py-3 text-left text-[13px] text-text-secondary transition-colors hover:text-text-primary',
                        GLASS_DIVIDER
                      )}
                    >
                      Ver produtos e detalhes da venda
                      <ChevronDown className={clsx('h-4 w-4 shrink-0 transition-transform', isOpen && 'rotate-180')} />
                    </button>
                    {isOpen && (
                      <div className="space-y-2 px-4 pb-3.5">
                        {item.products.length === 0 ? (
                          <p className="text-[13px] text-text-secondary">Não foi possível carregar os produtos deste pedido.</p>
                        ) : (
                          item.products.map((product) => (
                            <div key={product.saleOrderItemId} className="flex items-baseline justify-between gap-3">
                              <p className="min-w-0 text-[13px] leading-snug text-text-primary">
                                {product.productName}
                                <span className="block text-[12px] text-text-muted">
                                  {[product.brandName, `Qtd. ${product.quantity}`].filter(Boolean).join(' · ')}
                                </span>
                              </p>
                              <span className="shrink-0 text-[13px] tabular-nums text-text-secondary">
                                {formatCurrency(product.lineTotal || product.unitPrice * product.quantity)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
};

// ─── Modal do pedido ──────────────────────────────────────────────────────────

const OrderDetailModal = ({ order, onClose }: OrderDetailModalProps) => {
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<{ src: string; title: string } | null>(null);

  if (!order) return null;

  const status = paymentStatus(order.payment_status);
  const tracking = order.order_tracking_status ? getTrackingStatusInfo(order.order_tracking_status) : null;
  const hasShipping = (order.shipping_value ?? 0) > 0 || Boolean(order.order_tracking_status);
  const paymentLabel = PAYMENT_LABEL[order.payment_type] ?? order.payment_type;
  const productsCount = order.products.length;

  const copyTracking = () => {
    if (!order.order_tracking_code) return;
    void navigator.clipboard.writeText(order.order_tracking_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <ModalShell
      open={Boolean(order)}
      onClose={onClose}
      title={`Pedido #${order.sale_order_id}`}
      panelClassName={`w-[min(760px,96vw)] lg:w-[min(860px,94vw)] ${MODAL_BG}`}
    >
      <div className="space-y-5">
        {/* Data e status */}
        <div className="-mt-2 flex items-center justify-between gap-3">
          <p className="text-[13px] tabular-nums text-text-secondary">{formatOrderDateTime(order.paid_at ?? order.created_at)}</p>
          <Pill className={status.cls}>
            {order.payment_status === 'paid' && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
            {status.label}
          </Pill>
        </div>

        {/* Cliente e vendedor */}
        <div className={clsx('grid grid-cols-1 gap-4 border-y py-4 sm:grid-cols-2', GLASS_DIVIDER)}>
          <div className="min-w-0">
            <Eyebrow>Cliente</Eyebrow>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[15px] font-semibold text-text-primary">
              <span className="truncate">{order.client_name}</span>
              {order.include_insurance && <ShieldCheck className="h-4 w-4 shrink-0 text-ok" aria-label="Com seguro" />}
            </p>
            <p className="mt-0.5 text-[13px] tabular-nums text-text-secondary">{formatPhoneBR(order.client_phone)}</p>
          </div>
          <div className="min-w-0">
            <Eyebrow>Vendedor</Eyebrow>
            <p className="mt-1 truncate text-[15px] font-semibold text-text-primary">{order.seller_name ?? 'Não informado'}</p>
            <p className="mt-0.5 text-[13px] text-text-secondary">Pagamento via {paymentLabel}</p>
          </div>
        </div>

        {/* Produtos */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[15px] font-semibold text-text-primary">Produtos da venda</h3>
            <Pill className="bg-white/[0.06] text-text-secondary">{plural(productsCount, 'produto', 'produtos')}</Pill>
          </div>
          {productsCount === 0 ? (
            <p className={clsx('py-6 text-center text-sm text-text-secondary', GLASS_CARD)}>Nenhum produto neste pedido.</p>
          ) : (
            <ul className={clsx('divide-y px-4', GLASS_CARD, 'divide-white/[0.06]')}>
              {order.products.map((product, index) => {
                const lineTotal = product.subtotal || product.price * product.quantity;
                return (
                  <li key={`${product.product_id}-${index}`} className="flex items-center gap-3.5 py-3.5">
                    {product.image_url ? (
                      <button
                        type="button"
                        onClick={() => setPreview({ src: product.image_url, title: product.name })}
                        className="shrink-0 cursor-zoom-in rounded-xl transition-opacity hover:opacity-85"
                        aria-label={`Ver foto de ${product.name}`}
                      >
                        <img src={product.image_url} alt="" loading="lazy" className="h-14 w-14 rounded-xl bg-white object-contain p-1" />
                      </button>
                    ) : (
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/[0.04] text-text-muted" aria-hidden="true">
                        <Package className="h-5 w-5" strokeWidth={1.6} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-text-primary">{product.name}</p>
                      {product.brand && <p className="mt-0.5 truncate text-[13px] text-text-secondary">{product.brand}</p>}
                      <p className="mt-0.5 text-[12px] tabular-nums text-text-muted">
                        Qtd. {product.quantity} · {formatCurrency(product.price)}
                      </p>
                    </div>
                    <p className="shrink-0 text-[15px] font-semibold tabular-nums text-text-primary">{formatCurrency(lineTotal)}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Entrega e resumo financeiro */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <section className={clsx('space-y-3 p-4', GLASS_CARD)}>
            <h3 className="text-[15px] font-semibold text-text-primary">Entrega</h3>
            {tracking ? (
              <Pill className={clsx('bg-white/[0.06]', tracking.tone.text)}>
                <span className={clsx('h-1.5 w-1.5 rounded-full', tracking.tone.dot)} aria-hidden="true" />
                {tracking.label}
              </Pill>
            ) : (
              <Pill className="bg-white/[0.06] text-text-secondary">{hasShipping ? 'Frete (Melhor Envio)' : 'Entrega presencial'}</Pill>
            )}
            {order.order_tracking_code ? (
              <div className="space-y-1">
                <p className="text-[13px] text-text-secondary">Código de rastreio</p>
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
              </div>
            ) : (
              <p className="text-[13px] text-text-secondary">
                {hasShipping ? 'Código de rastreio ainda não gerado.' : 'Sem envio: o cliente retira ou recebe em mãos.'}
              </p>
            )}
          </section>

          <section className={clsx('flex flex-col p-4', GLASS_CARD)}>
            <h3 className="text-[15px] font-semibold text-text-primary">Resumo financeiro</h3>
            <dl className="mt-2 flex-1">
              <SummaryRow label="Subtotal" value={formatCurrency(order.subtotal)} />
              <SummaryRow
                label="Desconto"
                value={order.discount > 0 ? `− ${formatCurrency(order.discount)}` : formatCurrency(0)}
                muted={order.discount <= 0}
              />
              <SummaryRow label="Frete" value={formatCurrency(order.shipping_value ?? 0)} muted={!order.shipping_value} />
              {order.insurance_value > 0 && <SummaryRow label="Seguro" value={formatCurrency(order.insurance_value)} />}
              {order.payment_fee_value > 0 && <SummaryRow label="Taxa de pagamento" value={formatCurrency(order.payment_fee_value)} />}
            </dl>
            <div className={clsx('mt-2 flex items-baseline justify-between gap-4 border-t pt-3', GLASS_DIVIDER)}>
              <span className="text-[15px] font-semibold text-text-primary">
                {order.payment_status === 'paid' ? 'Total pago' : 'Total'}
              </span>
              <span className={clsx('text-xl font-semibold tabular-nums', order.payment_status === 'paid' ? 'text-ok' : 'text-text-primary')}>
                {formatCurrency(order.total_amount)}
              </span>
            </div>
          </section>
        </div>

        <ClientHistory key={order.sale_order_id} order={order} />
      </div>

      <ImagePreview src={preview?.src ?? null} title={preview?.title} onClose={() => setPreview(null)} />
    </ModalShell>
  );
};

export default OrderDetailModal;
