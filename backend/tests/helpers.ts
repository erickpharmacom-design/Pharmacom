import type { Writable } from 'node:stream';
import { buildApp } from '../src/app.js';
import type { AuthRepository, SessionTokens } from '../src/auth/auth.repository.js';
import type { DashboardRepository } from '../src/dashboard/dashboard.repository.js';

export const CLIENT_ID = 'test-client';
export const ORIGIN = 'http://localhost:5173';
export const HEADERS = { client_id: CLIENT_ID, 'content-type': 'application/json' };

export const SESSION: SessionTokens = {
  session_id: 'session-1',
  user_id: 'user-1',
  access_token: 'access-token-7f3a9c',
  refresh_token: 'refresh-token-b81e2d',
  expires_at: '2026-10-06T20:00:00.000Z',
};

export function makeRepo(overrides: Partial<AuthRepository> = {}): AuthRepository {
  return {
    login: async () => ({ ok: true, message: 'login successful', session: SESSION }),
    refresh: async () => SESSION,
    logout: async () => true,
    validate: async (token) => (token === SESSION.access_token ? { userId: SESSION.user_id, expiresAt: '2099-01-01T00:00:00.000Z' } : null),
    ping: async () => {},
    ...overrides,
  };
}

export function makeApp(
  repo: AuthRepository = makeRepo(),
  log?: { stream: Writable },
  dashboardRepo: DashboardRepository = makeDashboardRepo().repo,
) {
  // trustFlyClientIp: os testes de login simulam o proxy do Fly com o header.
  return buildApp({ config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID, trustFlyClientIp: true }, repo, dashboardRepo, log });
}

export const AUTH_HEADERS = { ...HEADERS, authorization: `Bearer ${SESSION.access_token}` };

export function makeDashboardRepo(overrides: Partial<DashboardRepository> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const track =
    (name: string, result: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, args]);
      return result;
    };
  const repo: DashboardRepository = {
    scoreboard: track('scoreboard', { reference: { date: '2026-10-08' } }),
    crmIndicators: track('crmIndicators', { totals: {} }),
    sales: track('sales', [{ id: 1, total_amount: 90 }]),
    ordersWithSellers: track('ordersWithSellers', { orders: [] }),
    sellersReport: track('sellersReport', { sellers: [] }),
    athletesPerformance: track('athletesPerformance', [{ athlete_id: 7 }]),
    athleteAcquisitionSales: track('athleteAcquisitionSales', [{ attribution_id: 1 }]),
    clientSaleOrders: track('clientSaleOrders', [{ sale_order_id: 9 }]),
    salePartnerLinkContext: track('salePartnerLinkContext', { sale_order_id: 42, linked: false }),
    linkSaleToPartnerManual: track('linkSaleToPartnerManual', { success: true, linked: true }),
    melhorEnvioOrderId: track('melhorEnvioOrderId', 'me-uuid') as DashboardRepository['melhorEnvioOrderId'],
    topProductsStock: track('topProductsStock', [{ product_id: 1, name: 'Produto A', units: 10 }]) as DashboardRepository['topProductsStock'],
    toggleLabelPrinted: track('toggleLabelPrinted', { found: true, labelPrintedAt: '2026-10-08T15:00:00.000Z' }) as DashboardRepository['toggleLabelPrinted'],
    incomeStatement: track('incomeStatement', { months: [], totals: {} }) as DashboardRepository['incomeStatement'],
    taxRates: track('taxRates', [{ month: '2026-10', rate_pct: 6 }]) as DashboardRepository['taxRates'],
    saveTaxRate: track('saveTaxRate', undefined) as DashboardRepository['saveTaxRate'],
    monthlyGoals: track('monthlyGoals', [{ month: '2026-11', revenue_goal: 50000 }]) as DashboardRepository['monthlyGoals'],
    goalChanges: track('goalChanges', []) as DashboardRepository['goalChanges'],
    revenueByMonth: track('revenueByMonth', [{ month: '2026-10', revenue: 41234.5 }]) as DashboardRepository['revenueByMonth'],
    saveMonthlyGoal: track('saveMonthlyGoal', undefined) as DashboardRepository['saveMonthlyGoal'],
    partnerResultRows: track('partnerResultRows', []) as DashboardRepository['partnerResultRows'],
    customerRows: track('customerRows', []) as DashboardRepository['customerRows'],
    abcProductRows: track('abcProductRows', []) as DashboardRepository['abcProductRows'],
    ...overrides,
  };
  return { repo, calls };
}
