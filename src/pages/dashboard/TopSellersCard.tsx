import { useEffect, useState } from 'react';
import { RefreshCw, Trophy } from 'lucide-react';
import {
  getSellersReport,
  type SellerReportRecord,
} from '@/services/sellers-report.service';
import { formatCurrency } from '@/utils/format';

interface TopSellersCardProps {
  startDate: string;
  endDate: string;
  periodLabel: string;
}

const rankStyle = [
  'border-amber-300/20 bg-amber-400/10 text-amber-200',
  'border-slate-300/15 bg-slate-300/[0.07] text-slate-200',
  'border-orange-300/15 bg-orange-400/[0.07] text-orange-200',
];

const TopSellersCard = ({
  startDate,
  endDate,
  periodLabel,
}: TopSellersCardProps) => {
  const [sellers, setSellers] = useState<SellerReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void getSellersReport({ startDate, endDate, signal: controller.signal })
      .then((report) => setSellers(report.sellers.slice(0, 3)))
      .catch((loadError) => {
        if (controller.signal.aborted) return;
        setSellers([]);
        setError(loadError instanceof Error ? loadError.message : 'Falha ao carregar os vendedores.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [endDate, reloadKey, startDate]);

  return (
    <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.025]">
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.05] px-4 py-3.5 sm:px-5">
        <div>
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-300/70" />
            <h2 className="text-[15px] font-semibold text-white">Top 3 vendedores</h2>
          </div>
          <p className="mt-1 text-[10px] text-text-secondary/40">{periodLabel}</p>
        </div>
        {error ? (
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] px-2.5 py-1.5 text-[10px] font-medium text-text-secondary/50 transition hover:border-white/[0.13] hover:text-white"
          >
            <RefreshCw className="h-3 w-3" />
            Tentar novamente
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="grid gap-3 p-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-xl bg-white/[0.035]" />
          ))}
        </div>
      ) : error ? (
        <p className="px-5 py-8 text-center text-xs text-rose-200/60">{error}</p>
      ) : sellers.length === 0 ? (
        <p className="px-5 py-8 text-center text-xs text-text-secondary/40">
          Nenhum vendedor com resultado no período.
        </p>
      ) : (
        <div className="grid gap-3 p-4 md:grid-cols-3">
          {sellers.map((seller, index) => (
            <article
              key={seller.sellerId}
              className="rounded-xl border border-white/[0.065] bg-white/[0.025] p-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-bold ${rankStyle[index]}`}>
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.1em] text-text-secondary/35">
                    Vendedor {index + 1}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-semibold text-white/85">{seller.sellerName}</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.05] pt-3">
                <div>
                  <p className="text-[9px] uppercase tracking-[0.08em] text-text-secondary/35">Valor</p>
                  <p className="mt-1 text-sm font-semibold text-white">{formatCurrency(seller.revenue)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[9px] uppercase tracking-[0.08em] text-text-secondary/35">Ticket médio</p>
                  <p className="mt-1 text-sm font-semibold text-white">{formatCurrency(seller.avgTicket)}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};

export default TopSellersCard;
