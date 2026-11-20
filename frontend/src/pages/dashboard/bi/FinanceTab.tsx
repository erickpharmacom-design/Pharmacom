import { useMemo } from 'react';
import clsx from 'clsx';
import { GLASS_DIVIDER } from '@/styles/glass';
import { errorMessage } from '../dashboardQueries';
import { brl, brlCompact, capitalize, monthName, num, pct } from './format';
import { periodLabel, type Period } from './period';
import { BarChart, Legend, LineChart, TooltipRow, splitPartial } from './charts';
import { ErrorState, KpiCard, Panel, PanelHeader, SkeletonBlock, SkeletonGrid } from './ui';
import { useCrmData } from './useCrmData';
import { INFO } from './glossary';
import IncomeStatementPanel from './IncomeStatementPanel';
import ProfitabilityPanel from './ProfitabilityPanel';
import AccountsSummaryPanel from './AccountsSummaryPanel';
import { useAccess } from '@/hooks/useAccess';
import { useExportSheets } from './excelExport';

const FinanceTab = ({ period }: { period: Period }) => {
  const { current, monthly } = useCrmData(period);
  const { can, ready } = useAccess();
  const canSeeDre = can('dre');
  // Área fechada por padrão: só mostra depois de saber as permissões.
  const canSeeAccounts = ready && can('accounts');
  const data = current.data;
  const months = useMemo(() => monthly.data?.monthly_series ?? [], [monthly.data]);
  useExportSheets(
    'finance.kpis',
    useMemo(() => {
      if (!data) return null;
      const t = data.totals;
      return [
        {
          name: 'Financeiro - indicadores',
          columns: [{ label: 'Indicador', width: 26 }, { label: 'Valor (R$)', kind: 'money' as const }, { label: 'Percentual', kind: 'pct' as const }, { label: 'Quantidade', kind: 'int' as const }],
          rows: [
            ['Faturamento bruto', t.revenue, null, null],
            ['Pedidos pagos', null, null, t.orders],
            ['Receita líquida', t.net_revenue, null, null],
            ['Receita de produtos', t.product_revenue, null, null],
            ['Descontos concedidos', t.discounts_total, null, null],
            ['CMV', t.cmv_total, null, null],
            ['Lucro bruto', t.gross_margin_value, null, null],
            ['Margem bruta', null, t.gross_margin_pct, null],
            ['Ticket médio', t.avg_ticket, null, null],
            ['Frete', t.shipping_total, null, null],
            ['Seguro', t.insurance_total, null, null]
          ]
        },
        {
          name: 'Financeiro - mês a mês',
          columns: [
            { label: 'Mês', kind: 'text' as const, width: 12 },
            { label: 'Faturamento', kind: 'money' as const },
            { label: 'Pedidos', kind: 'int' as const },
            { label: 'Ticket', kind: 'money' as const },
            { label: 'Descontos', kind: 'money' as const },
            { label: 'Receita líquida', kind: 'money' as const },
            { label: 'CMV', kind: 'money' as const },
            { label: 'Lucro bruto', kind: 'money' as const },
            { label: 'Margem', kind: 'pct' as const },
            { label: 'Crescimento', kind: 'pct' as const }
          ],
          rows: months.map((point, index) => [
            point.month,
            point.revenue,
            point.orders,
            point.avg_ticket,
            point.discounts_total,
            point.net_revenue,
            point.cmv,
            point.gross_margin_value,
            point.gross_margin_pct,
            index === months.length - 1 ? null : point.growth_pct
          ])
        }
      ];
    }, [data, months])
  );

  if (current.isPending) {
    return (
      <div className="space-y-4">
        <SkeletonGrid count={8} className="grid-cols-2 lg:grid-cols-4" />
        <SkeletonBlock height={300} />
      </div>
    );
  }
  if (!data) {
    return <ErrorState message={errorMessage(current.error, 'Falha ao carregar os indicadores financeiros.')} onRetry={() => void current.refetch()} />;
  }

  const { totals } = data;
  const labels = months.map((point) => capitalize(monthName(point.month)));
  const lastIndex = months.length - 1;

  return (
    <div className="space-y-4">
      {canSeeAccounts && <AccountsSummaryPanel />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Faturamento bruto"
          info={INFO.revenue}
          value={brlCompact(totals.revenue)}
          helper={`${num(totals.orders)} pedidos pagos`}
        />
        <KpiCard
          label="Receita líquida"
          info={INFO.netRevenue}
          value={brlCompact(totals.net_revenue)}
          helper={`Produtos ${brlCompact(totals.product_revenue)}`}
        />
        <KpiCard
          label="Descontos concedidos"
          info={INFO.discounts}
          value={brlCompact(totals.discounts_total)}
          helper={totals.product_revenue > 0 ? `${pct((totals.discounts_total / totals.product_revenue) * 100)} da receita de produtos` : undefined}
        />
        <KpiCard label="CMV" info={INFO.cmv} value={brlCompact(totals.cmv_total)} />
        <KpiCard
          label="Lucro bruto"
          info={INFO.grossProfit}
          value={brlCompact(totals.gross_margin_value)}
          tone={totals.gross_margin_value < 0 ? 'bad' : 'default'}
        />
        <KpiCard label="Margem bruta" info={INFO.grossMargin} value={pct(totals.gross_margin_pct)} />
        <KpiCard label="Ticket médio" info={INFO.avgTicket} value={brl(totals.avg_ticket)} />
        <KpiCard
          label="Frete e seguro"
          info={INFO.shippingInsurance}
          value={brlCompact(totals.shipping_total + totals.insurance_total)}
          helper={`Frete ${brlCompact(totals.shipping_total)} · seguro ${brlCompact(totals.insurance_total)}`}
        />
      </div>

      {canSeeDre && <IncomeStatementPanel period={period} />}
      {canSeeDre && <ProfitabilityPanel period={period} />}

      {monthly.error && !monthly.data ? (
        <ErrorState message={errorMessage(monthly.error, 'Falha ao carregar a evolução mensal.')} onRetry={() => void monthly.refetch()} />
      ) : months.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Panel>
              <PanelHeader title="Evolução do faturamento" subtitle="Bruto e líquido · últimos 6 meses (mês atual em andamento)" />
              <Legend
                items={[
                  { label: 'Faturamento bruto', tone: 'primary' },
                  { label: 'Receita líquida', tone: 'ok' },
                  { label: 'Mês atual (parcial)', tone: 'muted', style: 'dashed' }
                ]}
              />
              <div className="mt-3">
                <LineChart
                  ariaLabel="Faturamento bruto e receita líquida por mês"
                  xLabels={labels}
                  series={[
                    ...splitPartial('revenue', 'Bruto', 'primary', months.map((point) => point.revenue), { area: true }),
                    ...splitPartial('net', 'Líquida', 'ok', months.map((point) => point.net_revenue))
                  ]}
                  yFormat={brlCompact}
                  renderTooltip={(index) => (
                    <>
                      <p className="mb-1 text-[12px] text-text-muted">
                        {capitalize(monthName(months[index].month, true))}
                        {index === lastIndex ? ' · em andamento' : ''}
                      </p>
                      <TooltipRow tone="primary" label="Bruto" value={brl(months[index].revenue)} />
                      <TooltipRow tone="ok" label="Líquida" value={brl(months[index].net_revenue)} />
                    </>
                  )}
                />
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                title="Margem bruta"
                subtitle="Percentual por mês"
                info={INFO.marginChart}
              />
              <Legend items={[{ label: 'Margem bruta', tone: 'ok' }, { label: 'Mês atual (parcial)', tone: 'muted', style: 'dashed' }]} />
              <div className="mt-3">
                <LineChart
                  ariaLabel="Margem bruta por mês"
                  xLabels={labels}
                  series={splitPartial('margin', 'Margem', 'ok', months.map((point) => point.gross_margin_pct))}
                  yFormat={(value) => pct(value, 0)}
                  renderTooltip={(index) => (
                    <>
                      <p className="mb-1 text-[12px] text-text-muted">{capitalize(monthName(months[index].month, true))}</p>
                      <TooltipRow tone="ok" label="Margem" value={pct(months[index].gross_margin_pct)} />
                      <TooltipRow label="Lucro bruto" value={brl(months[index].gross_margin_value)} />
                    </>
                  )}
                />
              </div>
            </Panel>
          </div>

          <Panel>
            <PanelHeader
              title="Receita líquida: custo e lucro"
              subtitle="Cada barra é a receita líquida do mês, dividida em CMV e lucro bruto"
              info={INFO.profitChart}
            />
            <Legend items={[{ label: 'CMV', tone: 'muted', style: 'box' }, { label: 'Lucro bruto', tone: 'ok', style: 'box' }]} />
            <div className="mt-3">
              <BarChart
                ariaLabel="Receita líquida dividida entre CMV e lucro bruto por mês"
                mode="stacked"
                categories={labels}
                series={[
                  { key: 'cmv', label: 'CMV', tone: 'muted', values: months.map((point) => point.cmv), partialIndex: lastIndex },
                  { key: 'profit', label: 'Lucro bruto', tone: 'ok', values: months.map((point) => point.gross_margin_value), partialIndex: lastIndex }
                ]}
                yFormat={brlCompact}
                renderTooltip={(index) => {
                  const point = months[index];
                  return (
                    <>
                      <p className="mb-1 text-[12px] text-text-muted">
                        {capitalize(monthName(point.month, true))}
                        {index === lastIndex ? ' · em andamento' : ''}
                      </p>
                      <TooltipRow label="Receita líquida" value={brl(point.net_revenue)} />
                      <TooltipRow tone="muted" label="CMV" value={brl(point.cmv)} />
                      <TooltipRow tone="ok" label="Lucro bruto" value={brl(point.gross_margin_value)} />
                      <TooltipRow label="Descontos" value={brl(point.discounts_total)} />
                    </>
                  );
                }}
              />
            </div>
          </Panel>

          <Panel>
            <PanelHeader title="Mês a mês" subtitle="Últimos 6 meses" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className={clsx('border-b text-right text-[12.5px] text-text-secondary', GLASS_DIVIDER)}>
                    <th className="py-2 pr-4 text-left font-normal">Mês</th>
                    <th className="py-2 pr-4 font-normal">Faturamento</th>
                    <th className="py-2 pr-4 font-normal">Pedidos</th>
                    <th className="py-2 pr-4 font-normal">Ticket</th>
                    <th className="py-2 pr-4 font-normal">Descontos</th>
                    <th className="py-2 pr-4 font-normal">Receita líquida</th>
                    <th className="py-2 pr-4 font-normal">CMV</th>
                    <th className="py-2 pr-4 font-normal">Margem</th>
                    <th className="py-2 font-normal">Crescimento</th>
                  </tr>
                </thead>
                <tbody>
                  {[...months].reverse().map((point, reversedIndex) => {
                    const isCurrent = reversedIndex === 0;
                    return (
                      <tr key={point.month} className={clsx('border-b text-right tabular-nums last:border-b-0', GLASS_DIVIDER)}>
                        <td className="py-2.5 pr-4 text-left text-text-primary">
                          {capitalize(monthName(point.month, true))}
                          {isCurrent && <span className="ml-1.5 text-[12px] text-text-muted">em andamento</span>}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-text-primary">{brl(point.revenue)}</td>
                        <td className="py-2.5 pr-4 text-text-secondary">{num(point.orders)}</td>
                        <td className="py-2.5 pr-4 text-text-secondary">{brl(point.avg_ticket)}</td>
                        <td className="py-2.5 pr-4 text-text-secondary">{brl(point.discounts_total)}</td>
                        <td className="py-2.5 pr-4 text-text-secondary">{brl(point.net_revenue)}</td>
                        <td className="py-2.5 pr-4 text-text-secondary">{brl(point.cmv)}</td>
                        <td className="py-2.5 pr-4 text-text-primary">{pct(point.gross_margin_pct)}</td>
                        <td
                          className={clsx(
                            'py-2.5',
                            isCurrent || point.growth_pct === null ? 'text-text-muted' : point.growth_pct >= 0 ? 'text-ok' : 'text-danger'
                          )}
                          title={isCurrent ? 'Mês incompleto: compare pelo mesmo trecho na Visão executiva' : 'Mês completo vs mês anterior completo'}
                        >
                          {isCurrent || point.growth_pct === null ? '—' : `${point.growth_pct >= 0 ? '+' : '−'}${pct(Math.abs(point.growth_pct))}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      ) : null}

      <p className="text-[12px] text-text-muted">Indicadores do período: {periodLabel(period)}. Evolução: últimos 6 meses.</p>
    </div>
  );
};

export default FinanceTab;
