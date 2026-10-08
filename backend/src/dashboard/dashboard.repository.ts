import type { Pool } from 'pg';

export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface OptionalDateRange {
  startDate: string | null;
  endDate: string | null;
}

export interface DashboardRepository {
  scoreboard(referenceDate: string): Promise<unknown>;
  crmIndicators(range: OptionalDateRange): Promise<unknown>;
  sales(range: DateRange & { search: string | null }): Promise<unknown>;
  ordersWithSellers(range: DateRange): Promise<unknown>;
  sellersReport(range: DateRange): Promise<unknown>;
  athletesPerformance(): Promise<unknown>;
}

// Só chama funções existentes e somente leitura. Funções que retornam tabela
// passam por jsonb_agg para numeric/bigint chegarem ao front como números.
export function createPgDashboardRepository(db: Pick<Pool, 'query'>): DashboardRepository {
  const single = async (sql: string, params: unknown[]) => {
    const { rows } = await db.query(sql, params);
    return rows[0]?.result ?? null;
  };
  const list = async (sql: string, params: unknown[]) => (await single(sql, params)) ?? [];

  return {
    scoreboard: (referenceDate) =>
      single('select orders."1get_sales_scoreboard"($1::date) as result', [referenceDate]),

    crmIndicators: ({ startDate, endDate }) =>
      single('select orders."1get_crm_indicators"($1, $2) as result', [startDate, endDate]),

    sales: ({ startDate, endDate, search }) =>
      list(
        "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from orders.get_sales_dashboard($1::date, $2::date, $3) t",
        [startDate, endDate, search],
      ),

    ordersWithSellers: ({ startDate, endDate }) =>
      single('select orders.get_orders_with_sellers($1::date, $2::date) as result', [startDate, endDate]),

    sellersReport: ({ startDate, endDate }) =>
      single('select orders.get_paid_sales_by_seller($1, $2) as result', [startDate, endDate]),

    athletesPerformance: () =>
      list("select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_athletes_performance() t", []),
  };
}
