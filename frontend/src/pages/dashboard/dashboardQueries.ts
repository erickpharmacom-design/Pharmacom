import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { requestFresh } from '@/lib/freshRequests';
import { getAthleteAcquisitionSales, getAthletesPerformance, listAthleteLeads } from '@/services/athletes.service';
import { getCrmIndicators, getMelhorEnvioBalance, getSalesOrders, getSalesScoreboard, getTopProductsStock } from '@/services/orders.service';
import { getSellersReport } from '@/services/sellers-report.service';
import { getIncomeStatement, getTaxRates } from '@/services/income-statement.service';
import { getMonthlyGoals } from '@/services/monthly-goals.service';
import { getAbcCurve, getCustomerSegments, getPartnerResults } from '@/services/analytics.service';

// Todas as queries da tela Início ficam sob ['dashboard'] para "Atualizar" pegar a tela toda.
export const dashboardKeys = {
  all: ['dashboard'] as const,
  scoreboard: () => [...dashboardKeys.all, 'scoreboard'] as const,
  crm: (startDate: string, endDate: string) => [...dashboardKeys.all, 'crm', startDate, endDate] as const,
  orders: (startDate: string, endDate: string) => [...dashboardKeys.all, 'orders', startDate, endDate] as const,
  sellers: (startDate: string, endDate: string) => [...dashboardKeys.all, 'sellers', startDate, endDate] as const,
  athletes: () => [...dashboardKeys.all, 'athletes'] as const,
  partnerSales: () => [...dashboardKeys.all, 'partnerSales'] as const,
  partnerLeads: () => [...dashboardKeys.all, 'partnerLeads'] as const,
  melhorEnvioBalance: () => [...dashboardKeys.all, 'melhorEnvioBalance'] as const,
  topProductsStock: (startDate: string, endDate: string) => [...dashboardKeys.all, 'topProductsStock', startDate, endDate] as const,
  incomeStatementAll: () => [...dashboardKeys.all, 'incomeStatement'] as const,
  incomeStatement: (startDate: string, endDate: string) => [...dashboardKeys.incomeStatementAll(), startDate, endDate] as const,
  taxRates: () => [...dashboardKeys.all, 'taxRates'] as const,
  monthlyGoals: (month: string) => [...dashboardKeys.all, 'monthlyGoals', month] as const,
  partnerResults: (startDate: string, endDate: string) => [...dashboardKeys.all, 'partnerResults', startDate, endDate] as const,
  customerSegments: () => [...dashboardKeys.all, 'customerSegments'] as const,
  abcCurve: () => [...dashboardKeys.all, 'abcCurve'] as const,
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

export const useTopProductsStock = (startDate: string, endDate: string) =>
  useQuery({
    queryKey: dashboardKeys.topProductsStock(startDate, endDate),
    queryFn: () => getTopProductsStock({ startDate, endDate }),
    refetchInterval: 300 * SECOND,
    placeholderData: keepPreviousData,
  });

export const useIncomeStatement = (startDate: string, endDate: string) =>
  useQuery({
    queryKey: dashboardKeys.incomeStatement(startDate, endDate),
    queryFn: () => getIncomeStatement({ startDate, endDate }),
    refetchInterval: 300 * SECOND,
    placeholderData: keepPreviousData,
  });

export const useTaxRates = () =>
  useQuery({
    queryKey: dashboardKeys.taxRates(),
    queryFn: getTaxRates,
  });

export const useMonthlyGoals = (month: string, enabled = true) =>
  useQuery({
    queryKey: dashboardKeys.monthlyGoals(month),
    queryFn: () => getMonthlyGoals(month),
    enabled,
    placeholderData: keepPreviousData,
  });

export const usePartnerResults = (startDate: string, endDate: string) =>
  useQuery({
    queryKey: dashboardKeys.partnerResults(startDate, endDate),
    queryFn: () => getPartnerResults({ startDate, endDate }),
    refetchInterval: 300 * SECOND,
    placeholderData: keepPreviousData,
  });

export const useCustomerSegments = () =>
  useQuery({
    queryKey: dashboardKeys.customerSegments(),
    queryFn: getCustomerSegments,
    refetchInterval: 300 * SECOND,
  });

export const useAbcCurve = () =>
  useQuery({
    queryKey: dashboardKeys.abcCurve(),
    queryFn: getAbcCurve,
    refetchInterval: 300 * SECOND,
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

/** Um relatório de vendedores por intervalo (ex.: um por mês), reaproveitando o cache de cada um. */
export const useSellersReports = (ranges: { startDate: string; endDate: string }[]) =>
  useQueries({
    queries: ranges.map(({ startDate, endDate }) => ({
      queryKey: dashboardKeys.sellers(startDate, endDate),
      queryFn: ({ signal }: { signal: AbortSignal }) => getSellersReport({ startDate, endDate, signal }),
      staleTime: 5 * 60 * SECOND
    }))
  });

// Vendas atribuídas e leads trazem data: o período dos parceiros é calculado na tela.
export const useAthleteAcquisitionSales = () =>
  useQuery({
    queryKey: dashboardKeys.partnerSales(),
    queryFn: getAthleteAcquisitionSales,
    staleTime: 60 * SECOND
  });

export const useAthleteLeads = () =>
  useQuery({
    queryKey: dashboardKeys.partnerLeads(),
    queryFn: listAthleteLeads,
    staleTime: 60 * SECOND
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
