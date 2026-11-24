import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/Tabs';
import type { ClientFilters } from '@/services/crm.service';
import CrmOverviewTab from './CrmOverviewTab';
import CrmClientsTab from './CrmClientsTab';
import CrmCampaignsTab from './CrmCampaignsTab';

type CrmTab = 'overview' | 'clients' | 'campaigns';

const TABS: { value: CrmTab; label: string }[] = [
  { value: 'overview', label: 'Painel' },
  { value: 'clients', label: 'Clientes' },
  { value: 'campaigns', label: 'Campanhas' }
];

const isTab = (value: string | null): value is CrmTab => TABS.some((tab) => tab.value === value);

/** Segmentação Ouro/Prata/Bronze: painel, lista com filtros e campanhas por público. */
const CrmPage = () => {
  const [params, setParams] = useSearchParams();
  const tab: CrmTab = isTab(params.get('tab')) ? (params.get('tab') as CrmTab) : 'overview';
  // Filtros vindos do painel (ex.: clicar num segmento abre a lista filtrada).
  const [presetFilters, setPresetFilters] = useState<ClientFilters | null>(null);

  const go = (next: CrmTab) => setParams(next === 'overview' ? {} : { tab: next }, { replace: true });
  const openClients = (filters: ClientFilters) => {
    setPresetFilters(filters);
    go('clients');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="CRM"
        description="Segmentação Ouro/Prata/Bronze por valor e frequência, histórico de cada cliente e campanhas por público."
      />
      <Tabs items={TABS} value={tab} onChange={(value) => go(value as CrmTab)} />
      {tab === 'overview' && <CrmOverviewTab onOpenClients={openClients} />}
      {tab === 'clients' && <CrmClientsTab presetFilters={presetFilters} onPresetApplied={() => setPresetFilters(null)} />}
      {tab === 'campaigns' && <CrmCampaignsTab />}
    </div>
  );
};

export default CrmPage;
