import { useEffect, useState } from 'react';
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

const DashboardPage = () => {
  const [pageLoading, setPageLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const activeOrders = saleOrders.filter((o) => o.status !== 'finalizado' && o.status !== 'cancelado');
  const revenueMonth = saleOrders
    .filter((o) => {
      const createdAt = new Date(o.createdAt);
      const now = new Date();
      return (
        createdAt.getUTCFullYear() === now.getUTCFullYear() &&
        createdAt.getUTCMonth() === now.getUTCMonth()
      );
    })
    .reduce((acc, cur) => acc + cur.total, 0);
  const stockValue = products.reduce((acc, cur) => acc + cur.stock * cur.price * (1 - cur.margin), 0);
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
  const salesSeries = monthlyOrderTotals
    .slice(0, currentMonthIndex + 1)
    .map((total, monthIndex) => (total > 0 ? total : mockedMonthlySales[monthIndex] ?? 0));
  const visibleSalesLabels = salesMonthLabels.slice(0, currentMonthIndex + 1);
  const currentMonthRevenue = salesSeries.at(-1) ?? revenueMonth ?? 48200;
  const clientsById = new Map(
    clients.map((client) => [client.id, dashboardClientNames[client.id] ?? client.name])
  );

  if (pageLoading) {
    return (
      <div className="space-y-8">
        <PageHeader
          title="Dashboard"
          description= "Centro de controle da Pharmacom"
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando dashboard..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Dashboard"
        description="Centro de controle da Pharmacom"
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Valor total em estoque"
          value={formatCurrency(stockValue)}
        />
        <StatCard
          label="Faturamento do mês"
          value={formatCurrency(currentMonthRevenue)}
        />
        <StatCard
          label="Pedidos ativos"
          value={activeOrders.length}
          helper="Em trânsito + confirmados"
        />
      </div>

      <div className="space-y-6">
        <ChartCard
          title="Vendas ao longo do tempo"
          series={salesSeries}
          labels={visibleSalesLabels}
        />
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
