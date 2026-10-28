import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatusBadge from '@/components/ui/StatusBadge';

const SettingsPage = () => {
  const items = [
    {
      title: 'Preferências gerais',
      description: 'Idioma, fuso horário, aparência'
    },
    {
      title: 'Usuários e perfis',
      description: 'Permissões, convites e papéis'
    },
    {
      title: 'Alertas e notificações',
      description: 'Canais, regras e limites'
    },
    {
      title: 'Integrações',
      description: 'ERPs, BI, logística e pagamentos'
    }
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Configurações" description="Base para governança do hub" />
      <SectionCard title="Categorias" subtitle="Estrutura pronta para expansão">
        <ul className="border-t border-line">
          {items.map((item) => (
            <li
              key={item.title}
              className="flex items-start justify-between gap-4 border-b border-line py-4 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="text-[15px] font-medium text-text-primary">{item.title}</p>
                <p className="mt-0.5 text-[13px] text-text-secondary">{item.description}</p>
              </div>
              <StatusBadge label="Em breve" tone="info" subtle />
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
};

export default SettingsPage;
