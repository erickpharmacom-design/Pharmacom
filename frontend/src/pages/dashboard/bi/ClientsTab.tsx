import { useMemo } from 'react';
import { errorMessage, useSalesScoreboard } from '../dashboardQueries';
import { brl, brlCompact, capitalize, monthName, num, pct, share } from './format';
import { periodLabel, type Period } from './period';
import { BarChart, Legend, LineChart, TooltipRow, HBarList, splitPartial } from './charts';
import { ErrorState, KpiCard, Panel, PanelHeader, SkeletonBlock, SkeletonGrid } from './ui';
import { useCrmData } from './useCrmData';
import { INFO } from './glossary';
import BirthdaysPanel from './BirthdaysPanel';
import CustomerSegmentsPanel from './CustomerSegmentsPanel';

const ClientsTab = ({ period }: { period: Period }) => {
  const { current, monthly } = useCrmData(period);
  const scoreboard = useSalesScoreboard();
  const data = current.data;
  const months = useMemo(() => monthly.data?.monthly_series ?? [], [monthly.data]);

  const inPeriod = useMemo(() => {
    const series = data?.monthly_series ?? [];
    return {
      newClients: series.reduce((sum, point) => sum + point.new_clients, 0),
      returning: series.reduce((sum, point) => sum + point.returning_clients, 0),
      newRevenue: series.reduce((sum, point) => sum + point.new_clients_revenue, 0),
      returningRevenue: series.reduce((sum, point) => sum + point.returning_clients_revenue, 0)
    };
  }, [data]);

  if (current.isPending) {
    return (
      <div className="space-y-4">
        <SkeletonGrid count={8} className="grid-cols-2 lg:grid-cols-4" />
        <SkeletonBlock height={280} />
      </div>
    );
  }
  if (!data) {
    return <ErrorState message={errorMessage(current.error, 'Falha ao carregar os indicadores de clientes.')} onRetry={() => void current.refetch()} />;
  }

  const { crm, totals } = data;
  const revenueTotal = inPeriod.newRevenue + inPeriod.returningRevenue;
  const labels = months.map((point) => capitalize(monthName(point.month)));
  const lastIndex = months.length - 1;
  const topClients = scoreboard.data?.top_clients ?? [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Clientes que compraram"
          info={INFO.buyers}
          value={num(totals.unique_clients)}
          helper={`${num(inPeriod.newClients)} novos · ${num(inPeriod.returning)} recorrentes`}
        />
        <KpiCard
          label="Receita de recorrentes"
          info={INFO.recurringRevenue}
          value={pct(share(inPeriod.returningRevenue, revenueTotal))}
          helper={`${brlCompact(inPeriod.returningRevenue)} de ${brlCompact(revenueTotal)}`}
        />
        <KpiCard
          label="Taxa de recompra"
          info={INFO.repurchaseRate}
          value={pct(crm.repurchase_rate_pct)}
          helper={`${num(crm.repeat_clients)} de ${num(crm.clients_with_purchase)} clientes`}
        />
        <KpiCard label="LTV médio" info={INFO.ltv} value={crm.avg_ltv !== null ? brlCompact(crm.avg_ltv) : '—'} />
        <KpiCard label="Frequência de compra" info={INFO.frequency} value={crm.purchase_frequency !== null ? `${num(crm.purchase_frequency, 2)}×` : '—'} />
        <KpiCard
          label="Intervalo entre compras"
          info={INFO.purchaseInterval}
          value={crm.avg_days_between_purchases !== null ? `${num(crm.avg_days_between_purchases)} dias` : '—'}
        />
        <KpiCard label="Ticket médio" info={INFO.avgTicket} value={brl(totals.avg_ticket)} />
        <KpiCard label="Faturamento por cliente" info={INFO.revenuePerClient} value={totals.unique_clients > 0 ? brl(totals.revenue / totals.unique_clients) : '—'} />
      </div>

      {months.length > 0 && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel>
            <PanelHeader
              title="Novos vs recorrentes"
              subtitle="Clientes por mês · últimos 6 meses"
              info={INFO.newVsRecurring}
            />
            <Legend items={[{ label: 'Novos', tone: 'primary', style: 'box' }, { label: 'Recorrentes', tone: 'ok', style: 'box' }]} />
            <div className="mt-3">
              <BarChart
                ariaLabel="Clientes novos e recorrentes por mês"
                mode="stacked"
                categories={labels}
                series={[
                  { key: 'new', label: 'Novos', tone: 'primary', values: months.map((point) => point.new_clients), partialIndex: lastIndex },
                  { key: 'returning', label: 'Recorrentes', tone: 'ok', values: months.map((point) => point.returning_clients), partialIndex: lastIndex }
                ]}
                yFormat={(value) => num(value)}
                renderTooltip={(index) => {
                  const point = months[index];
                  return (
                    <>
                      <p className="mb-1 text-[12px] text-text-muted">
                        {capitalize(monthName(point.month, true))}
                        {index === lastIndex ? ' · em andamento' : ''}
                      </p>
                      <TooltipRow tone="primary" label="Novos" value={`${num(point.new_clients)} · ${brlCompact(point.new_clients_revenue)}`} />
                      <TooltipRow tone="ok" label="Recorrentes" value={`${num(point.returning_clients)} · ${brlCompact(point.returning_clients_revenue)}`} />
                    </>
                  );
                }}
              />
            </div>
          </Panel>

          <Panel>
            <PanelHeader
              title="Recorrência e ticket"
              subtitle="Participação de recorrentes e ticket médio por mês"
            />
            <Legend
              items={[
                { label: '% de clientes recorrentes', tone: 'ok' },
                { label: 'Ticket médio', tone: 'primary' },
                { label: 'Mês atual (parcial)', tone: 'muted', style: 'dashed' }
              ]}
            />
            <div className="mt-3 grid grid-cols-1 gap-2">
              <LineChart
                ariaLabel="Participação de clientes recorrentes por mês"
                height={150}
                xLabels={labels}
                series={splitPartial(
                  'returning',
                  'Recorrentes',
                  'ok',
                  months.map((point) => (point.unique_clients > 0 ? share(point.returning_clients, point.unique_clients) : null))
                )}
                yFormat={(value) => pct(value, 0)}
                renderTooltip={(index) => (
                  <>
                    <p className="mb-1 text-[12px] text-text-muted">{capitalize(monthName(months[index].month, true))}</p>
                    <TooltipRow tone="ok" label="Recorrentes" value={pct(share(months[index].returning_clients, months[index].unique_clients))} />
                  </>
                )}
              />
              <LineChart
                ariaLabel="Ticket médio por mês"
                height={150}
                xLabels={labels}
                series={splitPartial('ticket', 'Ticket médio', 'primary', months.map((point) => point.avg_ticket))}
                yFormat={brlCompact}
                renderTooltip={(index) => (
                  <>
                    <p className="mb-1 text-[12px] text-text-muted">{capitalize(monthName(months[index].month, true))}</p>
                    <TooltipRow tone="primary" label="Ticket médio" value={brl(months[index].avg_ticket)} />
                    <TooltipRow label="Pedidos" value={num(months[index].orders)} />
                  </>
                )}
              />
            </div>
          </Panel>
        </div>
      )}

      <Panel>
        <PanelHeader
          title="Clientes que mais compraram"
          subtitle="Mês atual"
          info={INFO.topClients}
        />
        <HBarList
          items={topClients.map((client) => ({
            key: String(client.client_id),
            label: client.client_name,
            value: client.revenue,
            valueLabel: brlCompact(client.revenue),
            detail: `${client.orders} ${client.orders === 1 ? 'pedido' : 'pedidos'}`
          }))}
          emptyLabel="Nenhuma compra no mês ainda."
        />
      </Panel>

      <CustomerSegmentsPanel />

      <BirthdaysPanel />

      <p className="text-[12px] text-text-muted">Indicadores de clientes referentes a {periodLabel(period)}.</p>
    </div>
  );
};

export default ClientsTab;
