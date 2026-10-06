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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => (
            <div key={item.title} className="card-surface p-4 rounded-2xl border border-white/5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{item.title}</p>
                  <p className="text-sm text-text-secondary">{item.description}</p>
                </div>
                <StatusBadge label="Em breve" tone="info" subtle />
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
};

export default SettingsPage;
