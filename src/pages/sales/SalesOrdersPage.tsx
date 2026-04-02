import { useEffect, useMemo, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import { saleOrders } from '@/mocks/orders';
import { clients } from '@/mocks/contacts';
import { formatCurrency, formatShortDate } from '@/utils/format';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

const statusLabel: Record<string, string> = {
  draft: 'Rascunho',
  orcamento: 'Orçamento',
  confirmado: 'Confirmado',
  pago: 'Pago',
  em_transito: 'Em trânsito',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado'
};

const statusTone: Record<string, any> = {
  draft: 'default',
  orcamento: 'info',
  confirmado: 'info',
  pago: 'success',
  em_transito: 'info',
  finalizado: 'success',
  cancelado: 'danger'
};

const SalesOrdersPage = () => {
  const [pageLoading, setPageLoading] = useState(true);
  const [status, setStatus] = useState<string>('all');
  const clientMap = useMemo(() => Object.fromEntries(clients.map((c) => [c.id, c.name])), []);

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const filtered = useMemo(() => {
    if (status === 'all') return saleOrders;
    return saleOrders.filter((o) => o.status === status);
  }, [status]);

  if (pageLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Pedidos de venda"
          description="Pipeline comercial com visão por status"
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando pedidos de venda..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pedidos de venda"
        description="Pipeline comercial com visão por status"
      />

      <SectionCard title="Pipeline" subtitle="Filtre por status ou prossiga para execução">
        <Tabs
          value={status}
          onChange={setStatus}
          items={[
            { value: 'all', label: 'Todos', count: saleOrders.length },
            { value: 'confirmado', label: 'Confirmados', count: saleOrders.filter((o) => o.status === 'confirmado').length },
            { value: 'pago', label: 'Pagos', count: saleOrders.filter((o) => o.status === 'pago').length },
            { value: 'em_transito', label: 'Em trânsito', count: saleOrders.filter((o) => o.status === 'em_transito').length },
            { value: 'finalizado', label: 'Finalizados', count: saleOrders.filter((o) => o.status === 'finalizado').length }
          ]}
        />

        <div className="mt-4">
          <DataTable
            data={filtered}
            columns={[
              { key: 'id', header: 'Pedido' },
              {
                key: 'status',
                header: 'Status',
                render: (row) => (
                  <StatusBadge label={statusLabel[row.status]} tone={statusTone[row.status]} />
                )
              },
              {
                key: 'clientId',
                header: 'Cliente',
                render: (row) => clientMap[row.clientId]
              },
              {
                key: 'total',
                header: 'Total',
                align: 'right',
                render: (row) => formatCurrency(row.total)
              },
              {
                key: 'margin',
                header: 'Margem',
                align: 'right',
                render: (row) => `${Math.round(row.margin * 100)}%`
              },
              {
                key: 'createdAt',
                header: 'Data',
                render: (row) => formatShortDate(row.createdAt)
              }
            ]}
          />
        </div>
      </SectionCard>
    </div>
  );
};

export default SalesOrdersPage;
