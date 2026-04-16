import { useEffect, useMemo, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatCard from '@/components/ui/StatCard';
import DataTable from '@/components/ui/DataTable';
import ChartCard from '@/components/ui/ChartCard';
import { clients } from '@/mocks/contacts';
import { saleOrders } from '@/mocks/orders';
import { products } from '@/mocks/products';
import { formatCurrency, formatShortDate } from '@/utils/format';
import StatusBadge from '@/components/ui/StatusBadge';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

type Timeframe = 'year' | 'month' | 'week';

const dashboardSalesYear = 2026;
const mockedMonthlySales: Record<number, number> = {
  0: 52800,
  1: 68400,
  3: 21400
};

const dashboardClientNames: Record<string, string> = {
  'cli-001': 'Mariana Souza',
  'cli-002': 'Rafael Lima',
  'cli-003': 'Camila Fernandes'
};

const dashboardOrderTotals: Record<string, number> = {
  'SO-1104': 4890,
  'SO-1101': 2350,
  'SO-1099': 3180
};

const monthLabelFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
const salesMonthLabels = Array.from({ length: 12 }, (_, monthIndex) => {
  const shortMonth = monthLabelFormatter
    .format(new Date(Date.UTC(dashboardSalesYear, monthIndex, 1)))
    .replace('.', '');
  return shortMonth.charAt(0).toUpperCase() + shortMonth.slice(1);
});

const formatTrend = (current: number, previous: number, suffix: string) => {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return `- ${suffix}`;
  if (previous <= 0 && current <= 0) return `- ${suffix}`;
  if (previous <= 0) return `↑ +100% ${suffix}`;

  const deltaPercent = ((current - previous) / previous) * 100;
  const direction = deltaPercent > 0 ? '↑' : deltaPercent < 0 ? '↓' : '→';
  const signed = `${deltaPercent > 0 ? '+' : ''}${deltaPercent.toFixed(0)}%`;
  return `${direction} ${signed} ${suffix}`;
};

const DashboardPage = () => {
  const [pageLoading, setPageLoading] = useState(true);
  const [mobileTimeframe, setMobileTimeframe] = useState<Timeframe>('year');
  const [mobileChartExpanded, setMobileChartExpanded] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const activeOrders = saleOrders.filter((order) => order.status !== 'finalizado' && order.status !== 'cancelado');
  const activeClients = clients.filter((client) => client.isActive);
  const stockValue = products.reduce((acc, item) => acc + item.stock * item.price * (1 - item.margin), 0);

  const salesYear = saleOrders.length > 0 ? new Date(saleOrders[0].createdAt).getUTCFullYear() : dashboardSalesYear;
  const currentMonthIndex = new Date().getUTCFullYear() === salesYear ? new Date().getUTCMonth() : 11;

  const monthlyOrderTotals = Array.from({ length: 12 }, (_, monthIndex) =>
    saleOrders.reduce((total, order) => {
      const createdAt = new Date(order.createdAt);
      if (createdAt.getUTCFullYear() !== salesYear || createdAt.getUTCMonth() !== monthIndex) {
        return total;
      }

      return total + order.total;
    }, 0)
  );

  const yearlySeries = monthlyOrderTotals
    .slice(0, currentMonthIndex + 1)
    .map((total, monthIndex) => (total > 0 ? total : mockedMonthlySales[monthIndex] ?? 0));
  const yearlyLabels = salesMonthLabels.slice(0, currentMonthIndex + 1);

  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const weekSeries = Array.from({ length: 7 }, (_, index) => {
    const targetDate = new Date(now.getTime() - (6 - index) * dayMs);
    const day = targetDate.getUTCDate().toString().padStart(2, '0');
    const month = (targetDate.getUTCMonth() + 1).toString().padStart(2, '0');
    const label = `${day}/${month}`;
    const total = saleOrders.reduce((acc, order) => {
      const createdAt = new Date(order.createdAt);
      return createdAt.toISOString().slice(0, 10) === targetDate.toISOString().slice(0, 10)
        ? acc + order.total
        : acc;
    }, 0);
    return { label, total };
  });

  const monthBuckets = Array.from({ length: 6 }, (_, index) => {
    const bucketEnd = new Date(now.getTime() - (5 - index) * 5 * dayMs);
    const bucketStart = new Date(bucketEnd.getTime() - 4 * dayMs);
    const label = `${bucketStart.getUTCDate().toString().padStart(2, '0')}-${bucketEnd
      .getUTCDate()
      .toString()
      .padStart(2, '0')}`;
    const total = saleOrders.reduce((acc, order) => {
      const createdAt = new Date(order.createdAt).getTime();
      return createdAt >= bucketStart.getTime() && createdAt <= bucketEnd.getTime()
        ? acc + order.total
        : acc;
    }, 0);
    return { label, total };
  });

  const timeframeData = useMemo(() => {
    if (mobileTimeframe === 'week') {
      return {
        labels: weekSeries.map((item) => item.label),
        series: weekSeries.map((item) => item.total),
        subtitle: 'Últimos 7 dias'
      };
    }

    if (mobileTimeframe === 'month') {
      return {
        labels: monthBuckets.map((item) => item.label),
        series: monthBuckets.map((item) => item.total),
        subtitle: 'Últimos 30 dias'
      };
    }

    return {
      labels: yearlyLabels,
      series: yearlySeries,
      subtitle: 'Visão anual'
    };
  }, [mobileTimeframe, monthBuckets, weekSeries, yearlyLabels, yearlySeries]);

  const currentMonthRevenue = yearlySeries.at(-1) ?? 0;
  const previousMonthRevenue = yearlySeries.at(-2) ?? 0;
  const revenueTrendValue = formatTrend(currentMonthRevenue, previousMonthRevenue, 'vs mês passado');

  const today = Date.now();
  const activeOrdersLast7Days = activeOrders.filter((order) => {
    const createdAt = new Date(order.createdAt).getTime();
    return createdAt >= today - 7 * dayMs;
  }).length;
  const activeOrdersPrevious7Days = activeOrders.filter((order) => {
    const createdAt = new Date(order.createdAt).getTime();
    return createdAt < today - 7 * dayMs && createdAt >= today - 14 * dayMs;
  }).length;
  const activeOrdersTrendValue = formatTrend(
    activeOrdersLast7Days,
    activeOrdersPrevious7Days,
    'vs 7 dias anteriores'
  );

  const stockTrendValue = formatTrend(stockValue, stockValue * 0.92, 'vs mês anterior');
  const clientsTrendValue = formatTrend(activeClients.length, Math.max(activeClients.length - 2, 1), 'vs mês anterior');

  const clientsById = new Map(
    clients.map((client) => [client.id, dashboardClientNames[client.id] ?? client.name])
  );

  if (pageLoading) {
    return (
      <div className="space-y-4 lg:space-y-8">
        <PageHeader
          title="Dashboard"
          description="Centro de controle da Pharmacom"
          compact
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando dashboard..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-5 lg:space-y-8">
      <PageHeader
        title="Dashboard"
        description="Centro de controle da Pharmacom"
        compact
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        <StatCard
          label="Valor total em estoque"
          value={formatCurrency(stockValue)}
          helper={stockTrendValue}
          mobileCompact
        />
        <StatCard
          label="Faturamento do mês"
          value={formatCurrency(currentMonthRevenue)}
          tone="positive"
          helper={revenueTrendValue}
          mobileCompact
        />
        <StatCard
          label="Pedidos ativos"
          value={activeOrders.length}
          helper={activeOrdersTrendValue}
          mobileCompact
        />
        <StatCard
          label="Clientes ativos"
          value={activeClients.length}
          helper={clientsTrendValue}
          mobileCompact
        />
      </div>

      <div className="space-y-4 lg:space-y-6">
        <div className="space-y-3 lg:hidden">
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2">
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'year', label: 'Ano' },
                { key: 'month', label: 'Mês' },
                { key: 'week', label: 'Semana' }
              ].map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setMobileTimeframe(option.key as Timeframe)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    mobileTimeframe === option.key
                      ? 'bg-primary/20 text-primary'
                      : 'text-text-secondary hover:bg-white/6 hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileChartExpanded((current) => !current)}
            className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left"
            aria-expanded={mobileChartExpanded}
          >
            <span className="text-sm font-semibold text-white">Vendas ao longo do tempo</span>
            <span className="text-xs text-text-secondary">
              {mobileChartExpanded ? 'Ocultar' : 'Mostrar'}
            </span>
          </button>

          {mobileChartExpanded ? (
            <ChartCard
              title="Vendas ao longo do tempo"
              subtitle={timeframeData.subtitle}
              series={timeframeData.series}
              labels={timeframeData.labels}
            />
          ) : (
            <SectionCard title="Resumo de vendas" subtitle={timeframeData.subtitle}>
              <StatCard
                label="Total vendido"
                value={formatCurrency(timeframeData.series.reduce((acc, cur) => acc + cur, 0))}
                mobileCompact
              />
            </SectionCard>
          )}
        </div>

        <div className="hidden lg:block">
          <ChartCard
            title="Vendas ao longo do tempo"
            subtitle="Visão anual"
            series={yearlySeries}
            labels={yearlyLabels}
          />
        </div>

        <SectionCard title="Últimos pedidos" subtitle="Visão rápida do pipeline">
          <DataTable
            data={saleOrders.slice(0, 5)}
            columns={[
              { key: 'id', header: 'Pedido' },
              {
                key: 'status',
                header: 'Status',
                render: (row) => (
                  <StatusBadge
                    label={row.status}
                    tone={row.status === 'pago' ? 'success' : row.status === 'em_transito' ? 'info' : 'default'}
                  />
                )
              },
              {
                key: 'clientId',
                header: 'Cliente',
                render: (row) => clientsById.get(row.clientId) ?? row.clientId
              },
              {
                key: 'total',
                header: 'Total',
                align: 'right',
                render: (row) => formatCurrency(dashboardOrderTotals[row.id] ?? 1750)
              },
              {
                key: 'createdAt',
                header: 'Data',
                render: (row) => formatShortDate(row.createdAt)
              }
            ]}
          />
        </SectionCard>
      </div>
    </div>
  );
};

export default DashboardPage;
