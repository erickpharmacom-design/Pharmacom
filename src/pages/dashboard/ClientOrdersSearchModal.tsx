import { useEffect, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import { getClientSaleOrders, type ClientSaleOrderSummary } from '@/services/athletes.service';
import { formatCurrency, formatPhoneBR } from '@/utils/format';
import { formatDateOnly } from './orderFormatting';
import OrderPartnerSection from './OrderPartnerSection';

interface ClientOrdersSearchModalProps {
  initialPhone: string;
  readOnly?: boolean;
  onClose: () => void;
}

const ClientOrdersSearchModal = ({ initialPhone, readOnly = false, onClose }: ClientOrdersSearchModalProps) => {
  const [orders, setOrders] = useState<ClientSaleOrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<ClientSaleOrderSummary | null>(null);
  const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(new Set());

  const toggleExpanded = (saleOrderId: string) => {
    setExpandedOrderIds((current) => {
      const next = new Set(current);
      if (next.has(saleOrderId)) {
        next.delete(saleOrderId);
      } else {
        next.add(saleOrderId);
      }
      return next;
    });
  };

  const runSearch = () => {
    const digits = initialPhone.replace(/\D/g, '');
    if (!digits) {
      setError('Telefone não informado para esta busca.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    void getClientSaleOrders(digits)
      .then((result) => setOrders(result))
      .catch((loadError) => {
        setOrders([]);
        setError(
          loadError instanceof Error ? loadError.message : 'Não foi possível buscar os pedidos deste cliente.'
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setSelectedOrder(null);
    setExpandedOrderIds(new Set());
    runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPhone]);

  const visibleOrders = readOnly ? orders.filter((order) => order.isPaid) : orders;

  return (
    <ModalShell
      open
      onClose={onClose}
      title={readOnly ? 'Histórico de pedidos do cliente' : 'Pedidos do cliente'}
      panelClassName="w-[min(560px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
    >
      <div className="space-y-4">
        <p className="text-sm text-[#9fb2ca]">{formatPhoneBR(initialPhone)}</p>

        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="h-16 animate-pulse rounded-xl bg-white/[0.05]" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
            <span>{error}</span>
            <button
              type="button"
              onClick={runSearch}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-rose-100/80 underline underline-offset-2 hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              Tentar novamente
            </button>
          </div>
        ) : visibleOrders.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8fa0b8]">Nenhum pedido encontrado para esse telefone.</p>
        ) : (
          <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
            {visibleOrders.map((order) => {
              const isSelected = !readOnly && selectedOrder?.saleOrderId === order.saleOrderId;
              const orderDate = order.soldAt ?? order.createdAt;
              const rowContent = (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#eef5ff]">Pedido #{order.saleOrderId}</p>
                    <p className="text-sm font-semibold tabular-nums text-primary">
                      {formatCurrency(order.amount)}
                    </p>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary/55">
                    <span>{orderDate ? formatDateOnly(orderDate) : '—'}</span>
                    <span>·</span>
                    <span className={order.isPaid ? 'text-emerald-300/80' : 'text-amber-300/80'}>
                      {order.isPaid ? 'Pago' : 'Não pago'}
                    </span>
                    {order.alreadyLinked && (
                      <>
                        <span>·</span>
                        <span className="text-sky-300/80">Já vinculado</span>
                      </>
                    )}
                  </div>
                </>
              );

              if (readOnly) {
                const isExpanded = expandedOrderIds.has(order.saleOrderId);
                return (
                  <div
                    key={order.saleOrderId}
                    className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.02]"
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpanded(order.saleOrderId)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0 flex-1">{rowContent}</div>
                      <ChevronDown
                        className={`mt-0.5 h-4 w-4 shrink-0 text-text-secondary/45 transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isExpanded && (
                      <div className="space-y-1.5 border-t border-white/10 bg-white/[0.015] px-4 py-3">
                        {order.products.length === 0 ? (
                          <p className="text-[12px] text-text-secondary/45">
                            Não foi possível carregar os produtos deste pedido.
                          </p>
                        ) : (
                          order.products.map((product) => (
                            <p
                              key={product.saleOrderItemId}
                              className="text-[12.5px] leading-snug text-[#c4d6ec]"
                            >
                              {product.brandName && <span>[ {product.brandName} ] - </span>}
                              <span>{product.productName}</span>
                              {product.quantity > 1 && (
                                <span className="ml-1.5 text-[11px] text-text-secondary/50">
                                  ×{product.quantity}
                                </span>
                              )}
                            </p>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={order.saleOrderId}
                  type="button"
                  onClick={() => setSelectedOrder(isSelected ? null : order)}
                  className={`w-full rounded-xl border px-4 py-3 text-left transition ${
                    isSelected
                      ? 'border-primary/50 bg-primary/[0.08]'
                      : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                  }`}
                >
                  {rowContent}
                </button>
              );
            })}
          </div>
        )}

        {!readOnly && selectedOrder && (
          <div className="border-t border-white/10 pt-4">
            <OrderPartnerSection
              key={selectedOrder.saleOrderId}
              clientPhone={selectedOrder.clientPhone}
              order={{
                saleOrderId: selectedOrder.saleOrderId,
                clientName: selectedOrder.clientName,
                amount: selectedOrder.amount,
                date: selectedOrder.soldAt ?? selectedOrder.createdAt,
              }}
            />
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export default ClientOrdersSearchModal;
