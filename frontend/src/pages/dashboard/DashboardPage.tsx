import { useState } from 'react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import RefreshButton from '@/components/ui/RefreshButton';
import MelhorEnvioBalanceCard from './MelhorEnvioBalanceCard';
import { useRefreshDashboard } from './dashboardQueries';
import SalesScoreboard from './SalesScoreboard';
import CrmIndicators from './CrmIndicators';
import TopSellersCard from './TopSellersCard';
import AthletePerformanceSection from './AthletePerformanceSection';

// Os pedidos do período ficam na tela Pedidos (/orders).
const DashboardPage = () => {
  const [refreshing, setRefreshing] = useState(false);
  const refreshDashboard = useRefreshDashboard();

  const refresh = async () => {
    setRefreshing(true);
    const updated = await refreshDashboard();
    setRefreshing(false);
    if (updated) {
      toast.success('Dados atualizados', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } else {
      toast.error('Não foi possível atualizar', {
        description: 'Tente novamente em alguns instantes.'
      });
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader
        title="Início"
        description="Visão geral das vendas, vendedores, parceiros e CRM"
        action={
          <div className="flex items-center gap-2">
            <MelhorEnvioBalanceCard />
            <RefreshButton onClick={() => void refresh()} loading={refreshing} label="Atualizar" />
          </div>
        }
        compact
      />

      <div>
        <SalesScoreboard />
        <TopSellersCard />
        <AthletePerformanceSection />
        <CrmIndicators />
      </div>
    </div>
  );
};

export default DashboardPage;
