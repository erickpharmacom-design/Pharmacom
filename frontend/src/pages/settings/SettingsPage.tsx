import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import StatusBadge from '@/components/ui/StatusBadge';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useAccess } from '@/hooks/useAccess';

const SettingsPage = () => {
  const { isOwner, can } = useAccess();
  const items = [
    {
      title: 'Preferências gerais',
      description: 'Idioma, fuso horário, aparência'
    },
    {
      title: 'Despesas: categorias',
      description: 'Cadastre as categorias usadas ao lançar despesas e recorrências',
      to: can('expense_categories', 'view') ? '/settings/expense-categories' : undefined
    },
    {
      title: 'Usuários e permissões',
      description: 'O que cada usuário pode ver e fazer em cada área',
      // Só o proprietário altera permissões.
      to: isOwner ? '/settings/permissions' : undefined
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
              {'to' in item && item.to ? (
                <Link to={item.to} className="inline-flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
                  Abrir <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <StatusBadge label={item.title === 'Usuários e permissões' ? 'Só o proprietário' : item.title === 'Despesas: categorias' ? 'Sem acesso' : 'Em breve'} tone="info" subtle />
              )}
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
};

export default SettingsPage;
