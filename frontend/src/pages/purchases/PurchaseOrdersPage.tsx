import { useEffect, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import { purchaseOrders } from '@/mocks/orders';
import { suppliers } from '@/mocks/products';
import { formatCurrency, formatShortDate } from '@/utils/format';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

const statusTone: Record<string, any> = {
  draft: 'default',
  confirmado: 'info',
  recebido: 'success',
  cancelado: 'danger'
};

const statusLabel: Record<string, string> = {
  draft: 'Rascunho',
  confirmado: 'Confirmado',
  recebido: 'Recebido',
  cancelado: 'Cancelado'
};

const PurchaseOrdersPage = () => {
  const [pageLoading, setPageLoading] = useState(true);
  const supplierMap = Object.fromEntries(suppliers.map((s) => [s.id, s.name]));

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  if (pageLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Pedidos de compra"
          description="Reposição e recebimento com clareza operacional"
        />
        <ListPageSkeleton loadingLabel="Carregando pedidos de compra…" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pedidos de compra"
        description="Reposição e recebimento com clareza operacional"
      />

      <SectionCard title="Pedidos" subtitle="Destaque para recebimento pendente">
        <DataTable
          data={purchaseOrders}
          columns={[
            {
              key: 'supplierId',
              header: 'Fornecedor',
              render: (row) => (
                <span className="font-medium text-text-primary">{supplierMap[row.supplierId]}</span>
              )
            },
            {
              key: 'id',
              header: 'Pedido',
              render: (row) => <span className="tabular-nums text-text-secondary">{row.id}</span>
            },
            {
              key: 'status',
              header: 'Status',
              render: (row) => <StatusBadge label={statusLabel[row.status]} tone={statusTone[row.status]} />
            },
            {
              key: 'total',
              header: 'Total',
              align: 'right',
              render: (row) => <span className="font-medium text-text-primary">{formatCurrency(row.total)}</span>
            },
            {
              key: 'expectedAt',
              header: 'Entrega',
              render: (row) => <span className="tabular-nums text-text-secondary">{formatShortDate(row.expectedAt)}</span>
            },
            {
              key: 'createdAt',
              header: 'Criado em',
              render: (row) => <span className="tabular-nums text-text-secondary">{formatShortDate(row.createdAt)}</span>
            }
          ]}
        />
      </SectionCard>
    </div>
  );
};

export default PurchaseOrdersPage;
