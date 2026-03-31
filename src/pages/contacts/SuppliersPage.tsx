import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import { suppliers } from '@/mocks/products';

const SuppliersPage = () => {
  return (
    <div className="space-y-6">
      <PageHeader title="Fornecedores" description="Parceiros de abastecimento" />
      <SectionCard>
        <DataTable
          data={suppliers}
          columns={[
            { key: 'name', header: 'Fornecedor' },
            { key: 'contact', header: 'Contato' },
            { key: 'phone', header: 'Telefone' },
            {
              key: 'city',
              header: 'Cidade',
              render: (row) => `${row.city}/${row.state}`
            }
          ]}
        />
      </SectionCard>
    </div>
  );
};

export default SuppliersPage;
