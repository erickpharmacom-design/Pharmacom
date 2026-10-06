import { useEffect } from 'react';
import { motion } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import PartnerTypeBadge from '@/components/ui/PartnerTypeBadge';
import type { AthleteAcquisitionSale, AthletePerformanceRecord } from '@/services/athletes.service';
import { formatCurrency } from '@/utils/format';
import AthleteAcquisitionPieChart from './AthleteAcquisitionPieChart';
import AthleteAcquisitionSalesList from './AthleteAcquisitionSalesList';

const formatPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

interface AthleteAcquisitionDetailPanelProps {
  athlete: AthletePerformanceRecord;
  sales: AthleteAcquisitionSale[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
}

const AthleteAcquisitionDetailPanel = ({
  athlete,
  sales,
  loading,
  error,
  onRetry,
  onClose,
}: AthleteAcquisitionDetailPanelProps) => {
  useBodyScrollLock(true);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <motion.div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <motion.div
        className="flex max-h-[92dvh] w-full max-w-[860px] flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b1420] shadow-[0_28px_70px_rgba(0,0,0,0.55)]"
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 10 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        role="dialog"
        aria-modal="true"
        aria-label={`Conversões de ${athlete.athleteName}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[16px] font-semibold text-white">Conversões de {athlete.athleteName}</h3>
              <PartnerTypeBadge profileType={athlete.profileType} />
            </div>
            <p className="mt-1 truncate text-[11px] text-text-secondary/50">
              <span className="font-semibold text-amber-100/90">{formatCurrency(athlete.acquisitionSalesAmount)}</span>
              {' adquiridos · '}
              {athlete.acquisitionSalesCount} {athlete.acquisitionSalesCount !== 1 ? 'conversões' : 'conversão'}
              {' · '}
              {athlete.leadsCount} lead{athlete.leadsCount !== 1 ? 's' : ''}
              {' · '}
              {formatPct(athlete.conversionRate)} conversão
            </p>
          </div>
          <motion.button
            type="button"
            onClick={onClose}
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.94 }}
            aria-label="Fechar"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.08] text-text-secondary/60 transition hover:border-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </motion.button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="grid gap-5 sm:grid-cols-[minmax(0,180px)_1fr]">
              <div className="mx-auto h-[152px] w-[152px] animate-pulse rounded-full bg-white/[0.05]" />
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="h-11 animate-pulse rounded-lg bg-white/[0.05]" />
                ))}
              </div>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-2.5 py-10 text-center">
              <p className="text-xs text-rose-200/60">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] px-2.5 py-1.5 text-[10px] font-medium text-text-secondary/50 transition hover:border-white/[0.13] hover:text-white"
              >
                <RefreshCw className="h-3 w-3" />
                Tentar novamente
              </button>
            </div>
          ) : sales.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-xs text-text-secondary/40">
                Nenhuma venda de aquisição atribuída a este parceiro ainda.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-[minmax(0,180px)_1fr] sm:items-start">
              <AthleteAcquisitionPieChart sales={sales} />
              <AthleteAcquisitionSalesList sales={sales} />
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default AthleteAcquisitionDetailPanel;
