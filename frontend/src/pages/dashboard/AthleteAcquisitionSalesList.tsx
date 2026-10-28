import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import type { AthleteAcquisitionSale } from '@/services/athletes.service';
import { formatCurrency, formatPhoneBR, isoToDateInputBR } from '@/utils/format';

interface AthleteAcquisitionSalesListProps {
  sales: AthleteAcquisitionSale[];
}

const AthleteAcquisitionSalesList = ({ sales }: AthleteAcquisitionSalesListProps) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <div className="max-h-[360px] min-w-0 overflow-y-auto border-t border-line">
      {sales.map((sale) => {
        const isOpen = expandedId === sale.attributionId;
        const totalItems = Math.round(sale.totalItems);

        return (
          <div key={sale.attributionId} className="border-b border-line last:border-b-0">
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : sale.attributionId)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-3 py-3 text-left transition-colors md:hover:bg-white/[0.025]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <p className="truncate text-[15px] font-medium text-text-primary">
                    {sale.clientName || 'Cliente não identificado'}
                  </p>
                  {sale.clientPhone && (
                    <span className="hidden shrink-0 text-[12.5px] tabular-nums text-text-muted sm:inline">
                      {formatPhoneBR(sale.clientPhone)}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[13px] tabular-nums text-text-secondary sm:truncate">
                  {sale.clientPhone && <span className="block text-text-muted sm:hidden">{formatPhoneBR(sale.clientPhone)}</span>}
                  Pedido #{sale.saleOrderId}
                  {sale.saleDate && ` · ${isoToDateInputBR(sale.saleDate)}`}
                  {' · '}
                  {sale.productsCount} produto{sale.productsCount !== 1 ? 's' : ''} • {totalItems} unidade
                  {totalItems !== 1 ? 's' : ''}
                </p>
              </div>
              <p className="shrink-0 text-[15px] font-semibold tabular-nums text-text-primary">
                {formatCurrency(sale.saleAmount)}
              </p>
              <motion.span
                animate={{ rotate: isOpen ? 180 : 0 }}
                transition={{ duration: 0.18 }}
                className="shrink-0 text-text-secondary"
              >
                <ChevronDown className="h-4 w-4" />
              </motion.span>
            </button>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  <div className="space-y-2 pb-3 pl-3">
                    {sale.products.map((product) => (
                      <div
                        key={product.saleOrderItemId || product.productId}
                        className="flex items-start justify-between gap-3 text-[13px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-text-primary">
                            {product.quantity}x {product.productName}
                          </p>
                          <p className="truncate text-[12.5px] text-text-muted">{product.brandName}</p>
                        </div>
                        <span className="shrink-0 tabular-nums text-text-secondary">
                          {formatCurrency(product.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
};

export default AthleteAcquisitionSalesList;
