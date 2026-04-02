import { useEffect, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatCard from '@/components/ui/StatCard';
import DataTable from '@/components/ui/DataTable';
import Timeline from '@/components/ui/Timeline';
import QuickActionCard from '@/components/ui/QuickActionCard';
import StatusBadge from '@/components/ui/StatusBadge';
import { stockBalances, stockMovements } from '@/mocks/inventory';
import { products } from '@/mocks/products';
import { formatCurrency, formatShortDate } from '@/utils/format';
import { ArrowDownLeft, ArrowUpRight, Wrench } from 'lucide-react';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

const InventoryPage = () => {
  const [pageLoading, setPageLoading] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const critical = stockBalances.filter((s) => s.quantity < s.minThreshold);
  const totalStock = stockBalances.reduce((acc, cur) => acc + cur.quantity, 0);
  const estimatedValue = products.reduce((acc, cur) => acc + cur.stock * cur.price * (1 - cur.margin), 0);

  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));

  if (pageLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Estoque"
          description="Controle de inventário com visão executiva"
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando estoque..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estoque"
        description="Controle de inventário com visão executiva"
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard label="Total em estoque" value={`${totalStock} un`} helper="Somando todos os armazéns" />
        <StatCard label="Valor estimado" value={formatCurrency(estimatedValue)} helper="Base de custo" />
        <StatCard label="Itens críticos" value={critical.length} helper="Abaixo do mínimo" tone="alert" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <SectionCard title="Saldo atual" subtitle="Visão por item">
            <DataTable
              data={stockBalances}
              columns={[
                {
                  key: 'productId',
                  header: 'Produto',
                  render: (row) => productMap[row.productId]?.name || row.productId
                },
                { key: 'warehouse', header: 'Armazém' },
                { key: 'quantity', header: 'Quantidade', align: 'right' },
                { key: 'minThreshold', header: 'Mínimo', align: 'right' },
                {
                  key: 'status',
                  header: 'Saúde',
                  render: (row) => {
                    const healthy = row.quantity >= row.minThreshold;
                    return (
                      <StatusBadge
                        label={healthy ? 'Ok' : 'Crítico'}
                        tone={healthy ? 'success' : 'warning'}
                        subtle
                      />
                    );
                  }
                }
              ]}
            />
          </SectionCard>

          <SectionCard title="Movimentações" subtitle="Eventos recentes">
            <Timeline
              items={stockMovements.map((mov) => ({
                title: `${mov.type === 'entrada' ? 'Entrada' : mov.type === 'saida' ? 'Saída' : 'Ajuste'} • ${mov.quantity} un`,
                description: `${productMap[mov.productId]?.name || ''} — ${mov.note || ''}`,
                timestamp: `${formatShortDate(mov.createdAt)} · R$ ${mov.unitCost.toFixed(2)}`,
                tone: mov.type === 'entrada' ? 'success' : mov.type === 'saida' ? 'warning' : 'info'
              }))}
            />
          </SectionCard>
        </div>

        <div className="space-y-4">
          <SectionCard title="Ações rápidas" subtitle="Processos frequentes">
            <div className="space-y-3">
              <QuickActionCard title="Registrar entrada" description="Compra, devolução ou produção" icon={ArrowDownLeft} />
              <QuickActionCard title="Registrar saída" description="Venda, transferência ou baixa" icon={ArrowUpRight} />
              <QuickActionCard title="Ajuste de inventário" description="Contagem cega, avaria" icon={Wrench} />
            </div>
          </SectionCard>
          <SectionCard title="Itens críticos" subtitle="Repor em breve">
            <ul className="space-y-3 text-sm">
              {critical.map((c) => (
                <li key={c.productId} className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">{productMap[c.productId]?.name}</p>
                    <p className="text-text-secondary">Saldo: {c.quantity} · Mín: {c.minThreshold}</p>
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

export default InventoryPage;
