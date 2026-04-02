import { useEffect, useMemo, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import SideDrawer from '@/components/ui/SideDrawer';
import { products, productGroups, suppliers } from '@/mocks/products';
import { Product } from '@/types/domain';
import { formatCurrency } from '@/utils/format';
import { Plus, Filter } from 'lucide-react';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';

const ProductsPage = () => {
  const [pageLoading, setPageLoading] = useState(true);
  const [selected, setSelected] = useState<Product | null>(null);
  const [groupFilter, setGroupFilter] = useState<string>('all');

  useEffect(() => {
    const timer = window.setTimeout(() => setPageLoading(false), 220);
    return () => window.clearTimeout(timer);
  }, []);

  const filtered = useMemo(() => {
    if (groupFilter === 'all') return products;
    return products.filter((p) => p.groupId === groupFilter);
  }, [groupFilter]);

  const groupMap = Object.fromEntries(productGroups.map((g) => [g.id, g.name]));
  const supplierMap = Object.fromEntries(suppliers.map((s) => [s.id, s.name]));

  if (pageLoading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Produtos"
          description="Catálogo operacional com leitura rápida e ações claras"
          action={
            <button className="px-4 py-2 rounded-xl bg-primary text-background font-semibold hover:bg-primary-dark transition inline-flex items-center gap-2">
              <Plus className="h-4 w-4" /> Novo produto
            </button>
          }
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando produtos..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Produtos"
        description="Catálogo operacional com leitura rápida e ações claras"
        action={
          <button className="px-4 py-2 rounded-xl bg-primary text-background font-semibold hover:bg-primary-dark transition inline-flex items-center gap-2">
            <Plus className="h-4 w-4" /> Novo produto
          </button>
        }
      />

      <SectionCard padded={false}>
        <div className="p-4 border-b border-white/5">
          <FilterBar
            searchPlaceholder="Buscar produto, código ou fornecedor"
            actions={
              <button className="px-3 py-2 rounded-xl border border-white/10 text-sm text-text-secondary hover:border-primary/50 inline-flex items-center gap-2">
                <Filter className="h-4 w-4" /> Filtros
              </button>
            }
          >
            <select
              className="bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            >
              <option value="all">Todos os grupos</option>
              {productGroups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </FilterBar>
        </div>
        <div className="p-4">
          <DataTable
            data={filtered}
            columns={[
              { key: 'name', header: 'Produto' },
              { key: 'code', header: 'Código' },
              {
                key: 'groupId',
                header: 'Grupo',
                render: (row) => groupMap[row.groupId]
              },
              {
                key: 'supplierId',
                header: 'Fornecedor',
                render: (row) => supplierMap[row.supplierId]
              },
              {
                key: 'price',
                header: 'Preço',
                align: 'right',
                render: (row) => formatCurrency(row.price)
              },
              {
                key: 'margin',
                header: 'Margem',
                align: 'right',
                render: (row) => `${Math.round(row.margin * 100)}%`
              },
              {
                key: 'stock',
                header: 'Estoque',
                align: 'right'
              },
              {
                key: 'status',
                header: 'Status',
                render: (row) => (
                  <StatusBadge
                    label={row.status === 'ativo' ? 'Ativo' : 'Inativo'}
                    tone={row.status === 'ativo' ? 'success' : 'danger'}
                    subtle
                  />
                )
              },
              {
                key: 'id',
                header: 'Detalhe',
                render: (row) => (
                  <button
                    className="text-primary text-sm hover:underline"
                    onClick={() => setSelected(row)}
                  >
                    Ver
                  </button>
                )
              }
            ]}
          />
        </div>
      </SectionCard>

      <SideDrawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.name}
      >
        {selected && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-text-secondary">Código</span>
              <span className="font-medium">{selected.code}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-secondary">Preço</span>
              <span className="font-medium">{formatCurrency(selected.price)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-secondary">Margem</span>
              <span className="font-medium">{Math.round(selected.margin * 100)}%</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-text-secondary">Estoque</span>
              <span className="font-medium">{selected.stock} un</span>
            </div>
            <div className="bg-white/5 rounded-xl p-3 border border-white/10">
              <p className="text-xs text-text-secondary mb-2">Próximas ações</p>
              <ul className="space-y-2 list-disc list-inside">
                <li>Validar ficha técnica com fornecedor</li>
                <li>Configurar níveis mínimos por armazém</li>
                <li>Conectar com pricing dinâmico (futuro)</li>
              </ul>
            </div>
          </div>
        )}
      </SideDrawer>
    </div>
  );
};

export default ProductsPage;
