import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { requestFresh } from '@/lib/freshRequests';
import { getAthletesPerformance } from '@/services/athletes.service';
import { getCrmIndicators, getMelhorEnvioBalance, getSalesOrders, getSalesScoreboard } from '@/services/orders.service';
import { getSellersReport } from '@/services/sellers-report.service';

// Todas as queries da tela Início ficam sob ['dashboard'] para "Atualizar" pegar a tela toda.
export const dashboardKeys = {
  all: ['dashboard'] as const,
  scoreboard: () => [...dashboardKeys.all, 'scoreboard'] as const,
  crm: (startDate: string, endDate: string) => [...dashboardKeys.all, 'crm', startDate, endDate] as const,
  orders: (startDate: string, endDate: string) => [...dashboardKeys.all, 'orders', startDate, endDate] as const,
  sellers: (startDate: string, endDate: string) => [...dashboardKeys.all, 'sellers', startDate, endDate] as const,
  athletes: () => [...dashboardKeys.all, 'athletes'] as const,
  melhorEnvioBalance: () => [...dashboardKeys.all, 'melhorEnvioBalance'] as const,
};

const SECOND = 1_000;

export const useSalesScoreboard = () =>
  useQuery({
    queryKey: dashboardKeys.scoreboard(),
    queryFn: getSalesScoreboard,
    refetchInterval: 120 * SECOND,
  });

export const useCrmIndicators = (startDate: string, endDate: string) =>
  useQuery({
    queryKey: dashboardKeys.crm(startDate, endDate),
    queryFn: () => getCrmIndicators({ startDate, endDate }),
    refetchInterval: 300 * SECOND,
    placeholderData: keepPreviousData,
  });

export const useSalesOrders = (startDate: string, endDate: string) =>
  useQuery({
    queryKey: dashboardKeys.orders(startDate, endDate),
    queryFn: () => getSalesOrders({ startDate, endDate }),
    refetchInterval: 60 * SECOND,
    placeholderData: keepPreviousData,
  });

export const useSellersReport = (startDate: string, endDate: string) =>
  useQuery({
    queryKey: dashboardKeys.sellers(startDate, endDate),
    queryFn: ({ signal }) => getSellersReport({ startDate, endDate, signal }),
    placeholderData: keepPreviousData,
  });

export const useAthletesPerformance = () =>
  useQuery({
    queryKey: dashboardKeys.athletes(),
    queryFn: getAthletesPerformance,
  });

export const useMelhorEnvioBalance = () =>
  useQuery({
    queryKey: dashboardKeys.melhorEnvioBalance(),
    queryFn: getMelhorEnvioBalance,
    refetchInterval: 120 * SECOND,
    retry: 1,
  });

// "Atualizar": pede dados novos ao backend (passando por cima do cache dele)
// e recarrega todas as queries ativas da tela. Retorna se todas deram certo.
export const useRefreshDashboard = () => {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    requestFresh();
    await queryClient.refetchQueries({ queryKey: dashboardKeys.all, type: 'active' });
    return queryClient
      .getQueryCache()
      .findAll({ queryKey: dashboardKeys.all, type: 'active' })
      .every((query) => query.state.status !== 'error');
  }, [queryClient]);
};

export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;
