import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import { clients, sellers } from '@/mocks/contacts';

const statusTone: Record<string, any> = {
  ativo: 'success',
  risky: 'warning',
  inativo: 'danger'
};

const statusLabel: Record<string, string> = {
  ativo: 'Ativo',
  risky: 'Risco',
  inativo: 'Inativo'
};

const ClientsPage = () => {
  const sellerMap = Object.fromEntries(sellers.map((s) => [s.id, s.name]));

  return (
    <div className="space-y-6">
      <PageHeader title="Clientes" description="Gestão de contatos comerciais" />
      <SectionCard>
        <DataTable
          data={clients}
          columns={[
            { key: 'name', header: 'Cliente' },
            { key: 'phone', header: 'Telefone' },
            { key: 'city', header: 'Cidade' },
            {
              key: 'sellerId',
              header: 'Vendedor',
              render: (row) => sellerMap[row.sellerId]
            },
            {
              key: 'status',
              header: 'Status',
              render: (row) => <StatusBadge label={statusLabel[row.status]} tone={statusTone[row.status]} />
            }
          ]}
        />
      </SectionCard>
    </div>
  );
};

export default ClientsPage;
