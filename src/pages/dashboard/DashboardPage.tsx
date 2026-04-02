import { useEffect, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatCard from '@/components/ui/StatCard';
import DataTable from '@/components/ui/DataTable';
import Timeline from '@/components/ui/Timeline';
import ChartCard from '@/components/ui/ChartCard';
import { saleOrders } from '@/mocks/orders';
import { stockMovements } from '@/mocks/inventory';
import { products } from '@/mocks/products';
import { formatCurrency, formatDateTime, formatShortDate } from '@/utils/format';
import StatusBadge from '@/components/ui/StatusBadge';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

const DashboardPage = () => {
  const [pageLoading, setPageLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const activeOrders = saleOrders.filter((o) => o.status !== 'finalizado' && o.status !== 'cancelado');
  const revenueToday = saleOrders
    .filter((o) => new Date(o.createdAt).toDateString() === new Date().toDateString())
    .reduce((acc, cur) => acc + cur.total, 0);
  const lowStock = products.filter((p) => p.stock < 30).length;
  const stockValue = products.reduce((acc, cur) => acc + cur.stock * cur.price * (1 - cur.margin), 0);

  if (pageLoading) {
    return (
      <div className="space-y-8">
        <PageHeader
          title="Dashboard"
          description="Cockpit operacional do hub Pharmacom Labs"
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
        description="Cockpit operacional do hub Pharmacom Labs"
      />

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <StatCard
          label="Faturamento do dia"
          value={formatCurrency(revenueToday || 48200)}
          helper="Meta diária: R$ 75k"
          trend={{ value: '+8.2%', direction: 'up' }}
        />
        <StatCard
          label="Pedidos ativos"
          value={activeOrders.length}
          helper="Em trânsito + confirmados"
          trend={{ value: '12 em rota', direction: 'flat' }}
        />
        <StatCard
          label="Produtos críticos"
          value={lowStock}
          helper="Abaixo do mínimo"
          tone="alert"
          trend={{ value: '+3 hoje', direction: 'up' }}
        />
        <StatCard
          label="Valor total em estoque"
          value={formatCurrency(stockValue)}
          helper="Custo médio ponderado"
          trend={{ value: '+2.4% semana', direction: 'up' }}
          tone="positive"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 space-y-6">
          <ChartCard
            title="Vendas ao longo do tempo"
            subtitle={`Volume em BRL (jan a dez de ${new Date().getFullYear()})`}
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
                { key: 'clientId', header: 'Cliente' },
                {
                  key: 'total',
                  header: 'Total',
                  align: 'right',
                  render: (row) => formatCurrency(row.total)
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

        <div className="space-y-6">
          <SectionCard title="Movimentações de estoque" subtitle="Últimas entradas e saídas">
            <Timeline
              items={stockMovements.slice(0, 6).map((mov) => ({
                title: `${mov.type === 'entrada' ? 'Entrada' : mov.type === 'saida' ? 'Saída' : 'Ajuste'} • ${mov.quantity} un`,
                description: mov.note,
                timestamp: formatDateTime(mov.createdAt),
                tone: mov.type === 'entrada' ? 'success' : mov.type === 'saida' ? 'warning' : 'info'
              }))}
            />
          </SectionCard>
          <SectionCard title="Produtos críticos" subtitle="Abaixo do mínimo">
            <ul className="space-y-3">
              {products
                .filter((p) => p.stock < 30)
                .slice(0, 5)
                .map((p) => (
                  <li key={p.id} className="flex items-center justify-between text-sm">
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-text-secondary">Saldo atual: {p.stock} un</p>
                    </div>
                    <StatusBadge label="Repor" tone="warning" />
                  </li>
                ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;

