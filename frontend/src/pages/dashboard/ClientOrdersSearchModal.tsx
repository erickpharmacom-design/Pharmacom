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
      panelClassName="w-[min(560px,96vw)]"
    >
      <div className="space-y-4">
        <p className="text-sm tabular-nums text-text-secondary">{formatPhoneBR(initialPhone)}</p>

        {loading ? (
          <div aria-busy="true" aria-label="Carregando pedidos do cliente">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="flex items-center gap-3 border-b border-line py-4 last:border-b-0">
                <span className="flex flex-1 flex-col gap-2">
                  <span className="h-3.5 w-1/3 animate-pulse rounded bg-white/[0.06]" />
                  <span className="h-3 w-1/4 animate-pulse rounded bg-white/[0.04]" />
                </span>
                <span className="h-3.5 w-20 animate-pulse rounded bg-white/[0.06]" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-1 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            <span>{error}</span>
            <button
              type="button"
              onClick={runSearch}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Tentar novamente
            </button>
          </div>
        ) : visibleOrders.length === 0 ? (
          <p className="py-8 text-center text-sm text-text-secondary">Nenhum pedido encontrado para esse telefone.</p>
        ) : (
          <div className="max-h-[320px] overflow-y-auto border-t border-line">
            {visibleOrders.map((order) => {
              const isSelected = !readOnly && selectedOrder?.saleOrderId === order.saleOrderId;
              const orderDate = order.soldAt ?? order.createdAt;
              const rowContent = (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[15px] font-medium text-text-primary">Pedido #{order.saleOrderId}</p>
                    <p className="text-[15px] font-semibold tabular-nums text-text-primary">
                      {formatCurrency(order.amount)}
                    </p>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-text-secondary">
                    <span className="tabular-nums">{orderDate ? formatDateOnly(orderDate) : '—'}</span>
                    <span className={order.isPaid ? 'inline-flex items-center gap-1.5 text-ok' : 'inline-flex items-center gap-1.5 text-warn'}>
                      <span className={order.isPaid ? 'h-1.5 w-1.5 rounded-full bg-ok' : 'h-1.5 w-1.5 rounded-full bg-warn'} aria-hidden="true" />
                      {order.isPaid ? 'Pago' : 'Não pago'}
                    </span>
                    {order.alreadyLinked && <span className="text-primary">Já vinculado</span>}
                  </div>
                </>
              );

              if (readOnly) {
                const isExpanded = expandedOrderIds.has(order.saleOrderId);
                return (
                  <div key={order.saleOrderId} className="border-b border-line last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleExpanded(order.saleOrderId)}
                      aria-expanded={isExpanded}
                      className="flex w-full items-start gap-3 py-3 text-left"
                    >
                      <div className="min-w-0 flex-1">{rowContent}</div>
                      <ChevronDown
                        className={`mt-1 h-4 w-4 shrink-0 text-text-secondary transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isExpanded && (
                      <div className="space-y-1.5 pb-3 pl-3">
                        {order.products.length === 0 ? (
                          <p className="text-[13px] text-text-secondary">
                            Não foi possível carregar os produtos deste pedido.
                          </p>
                        ) : (
                          order.products.map((product) => (
                            <p key={product.saleOrderItemId} className="text-[13px] leading-snug text-text-primary">
                              {product.brandName && <span className="text-text-muted">{product.brandName} · </span>}
                              <span>{product.productName}</span>
                              {product.quantity > 1 && (
                                <span className="ml-1.5 tabular-nums text-text-secondary">×{product.quantity}</span>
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
                  aria-pressed={isSelected}
                  onClick={() => setSelectedOrder(isSelected ? null : order)}
                  className={`flex w-full items-start gap-3 border-b border-line py-3 text-left transition-colors last:border-b-0 ${
                    isSelected ? 'bg-white/[0.045]' : 'hover:bg-white/[0.025]'
                  }`}
                >
                  <span
                    className={`mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                      isSelected ? 'bg-primary' : 'ring-1 ring-inset ring-white/20'
                    }`}
                    aria-hidden="true"
                  >
                    {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-background" />}
                  </span>
                  <div className="min-w-0 flex-1">{rowContent}</div>
                </button>
              );
            })}
          </div>
        )}

        {!readOnly && selectedOrder && (
          <div className="border-t border-line pt-4">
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
