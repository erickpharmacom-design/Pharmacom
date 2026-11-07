import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Tabs from '@/components/ui/Tabs';
import { getProfitability, type ProfitLine } from '@/services/finance-reports.service';
import { errorMessage } from '../dashboardQueries';
import { brl, pct } from './format';
import { periodLabel, type Period } from './period';
import { ErrorState, Panel, PanelHeader, SkeletonBlock } from './ui';

type View = 'products' | 'brands' | 'orders' | 'payments';

const INFO =
  'Quanto cada produto, marca, pedido e forma de pagamento deixa depois de devoluções, descontos, impostos e CMV.\n\nA receita de cada pedido (com frete) é repartida entre os itens pelo valor deles, então a soma bate com a receita bruta da DRE. Impostos pela alíquota efetiva do mês. Em pedidos e formas de pagamento, a etiqueta também sai.';

const qty = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const br = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '');

/** Rentabilidade por produto, marca, pedido e forma de pagamento (RN-100, RN-101). */
const ProfitabilityPanel = ({ period }: { period: Period }) => {
  const [view, setView] = useState<View>('products');
  const [showAll, setShowAll] = useState(false);
  const query = useQuery({
    queryKey: ['finance', 'profitability', period.startDate, period.endDate],
    queryFn: () => getProfitability(period.startDate, period.endDate),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000
  });
  const data = query.data;
  const lines: ProfitLine[] = useMemo(() => (data ? data[view] : []), [data, view]);
  const shown = showAll ? lines : lines.slice(0, 15);
  const withResult = view === 'orders' || view === 'payments';
  const mismatch = data && Math.abs(data.totals.revenue - data.dreGrossRevenue) > 0.05;

  return (
    <Panel>
      <PanelHeader
        title="Rentabilidade"
        subtitle="Contribuição depois de devoluções, descontos, impostos e CMV"
        info={INFO}
        action={<span className="rounded-lg bg-white/[0.04] px-2.5 py-1 text-[12.5px] tabular-nums text-text-secondary">{periodLabel(period)}</span>}
      />
      {query.isPending ? (
        <SkeletonBlock height={260} />
      ) : !data ? (
        <ErrorState message={errorMessage(query.error, 'Falha ao carregar a rentabilidade.')} onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-3">
          <Tabs
            dense
            value={view}
            onChange={(value) => {
              setView(value as View);
              setShowAll(false);
            }}
            items={[
              { value: 'products', label: 'Produtos', count: data.products.length },
              { value: 'brands', label: 'Marcas', count: data.brands.length },
              { value: 'orders', label: 'Pedidos', count: data.ordersCount },
              { value: 'payments', label: 'Forma de pagamento', count: data.payments.length }
            ]}
            rightSlot={
              <span className="text-[12.5px] text-text-muted">
                Receita {brl(data.totals.revenue)} · contribuição {brl(data.totals.contribution)}
                {data.totals.marginPct !== null ? ` (${pct(data.totals.marginPct, 1)})` : ''}
              </span>
            }
          />
          {mismatch && <p className="text-[12px] text-warn">A soma não bateu com a receita bruta da DRE ({brl(data.dreGrossRevenue)}). Avise o suporte.</p>}
          {lines.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-text-muted">Nenhuma venda paga no período.</p>
          ) : (
            <div className="-mx-1 overflow-x-auto px-1">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead className="text-left text-[12px] text-text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{view === 'orders' ? 'Pedido' : view === 'payments' ? 'Forma' : view === 'brands' ? 'Marca' : 'Produto'}</th>
                    <th className="px-2 py-2 text-right font-medium">{view === 'products' ? 'Qtd.' : 'Pedidos'}</th>
                    <th className="px-2 py-2 text-right font-medium">Receita</th>
                    <th className="px-2 py-2 text-right font-medium">Dev. e desc.</th>
                    <th className="px-2 py-2 text-right font-medium">Impostos</th>
                    <th className="px-2 py-2 text-right font-medium">CMV</th>
                    {withResult && <th className="px-2 py-2 text-right font-medium">Etiqueta</th>}
                    <th className="px-2 py-2 text-right font-medium">{withResult ? 'Resultado' : 'Contribuição'}</th>
                    <th className="py-2 pl-2 text-right font-medium">Margem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {shown.map((line) => {
                    const value = withResult ? line.result ?? line.contribution : line.contribution;
                    return (
                      <tr key={line.key}>
                        <td className="max-w-[280px] py-2 pr-3">
                          <span className="block truncate text-text-primary">{view === 'orders' ? `#${line.key} · ${line.label}` : line.label}</span>
                          {view === 'orders' && (
                            <span className="text-[11.5px] text-text-muted">
                              {br(line.soldOn)} · {line.paymentLabel}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{view === 'products' ? qty(line.quantity) : line.orders}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-primary">{brl(line.revenue)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.refunds + line.discounts)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.taxes)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.cmv)}</td>
                        {withResult && <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.labelCost ?? 0)}</td>}
                        <td className={clsx('px-2 py-2 text-right font-medium tabular-nums', value < 0 ? 'text-danger' : 'text-text-primary')}>{brl(value)}</td>
                        <td className={clsx('py-2 pl-2 text-right tabular-nums', line.marginPct !== null && line.marginPct < 0 ? 'text-danger' : 'text-text-secondary')}>
                          {line.marginPct === null ? '—' : pct(line.marginPct, 1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {lines.length > 15 && (
            <button type="button" onClick={() => setShowAll((value) => !value)} className="text-[12.5px] font-medium text-primary hover:underline">
              {showAll ? 'Mostrar menos' : `Mostrar todos (${lines.length}${view === 'orders' && data.ordersCount > lines.length ? ` de ${data.ordersCount}` : ''})`}
            </button>
          )}
        </div>
      )}
    </Panel>
  );
};

export default ProfitabilityPanel;
