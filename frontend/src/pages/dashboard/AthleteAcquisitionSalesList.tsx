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
    <div className="max-h-[360px] min-w-0 divide-y divide-white/[0.05] overflow-y-auto pr-1">
      {sales.map((sale) => {
        const isOpen = expandedId === sale.attributionId;
        const totalItems = Math.round(sale.totalItems);

        return (
          <div key={sale.attributionId} className="py-1.5">
            <button
              type="button"
              onClick={() => setExpandedId(isOpen ? null : sale.attributionId)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-white/[0.03]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <p className="truncate text-[12.5px] font-semibold text-white/90">
                    {sale.clientName || 'Cliente não identificado'}
                  </p>
                  {sale.clientPhone && (
                    <span className="shrink-0 text-[10px] text-text-secondary/40">
                      {formatPhoneBR(sale.clientPhone)}
                    </span>
                  )}
                </div>
                <p className="truncate text-[10.5px] text-text-secondary/45">
                  Pedido #{sale.saleOrderId}
                  {sale.saleDate && ` · ${isoToDateInputBR(sale.saleDate)}`}
                  {' · '}
                  {sale.productsCount} produto{sale.productsCount !== 1 ? 's' : ''} • {totalItems} unidade
                  {totalItems !== 1 ? 's' : ''}
                </p>
              </div>
              <p className="shrink-0 text-[13px] font-bold tabular-nums text-primary">
                {formatCurrency(sale.saleAmount)}
              </p>
              <motion.span
                animate={{ rotate: isOpen ? 180 : 0 }}
                transition={{ duration: 0.18 }}
                className="shrink-0 text-text-secondary/40"
              >
                <ChevronDown className="h-3.5 w-3.5" />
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
                  <div className="mx-1.5 mt-1 space-y-1.5 rounded-lg bg-white/[0.025] px-3 py-2">
                    {sale.products.map((product) => (
                      <div
                        key={product.saleOrderItemId || product.productId}
                        className="flex items-start justify-between gap-3 text-[11px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-text-secondary/70">
                            {product.quantity}x {product.productName}
                          </p>
                          <p className="truncate text-[10px] text-text-secondary/40">{product.brandName}</p>
                        </div>
                        <span className="shrink-0 tabular-nums text-text-secondary/70">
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
