import type { Pool } from 'pg';
import { isRaisedException } from '../http/db-errors.js';
import { type AnalyticsRepository, createPgAnalyticsRepository } from './analytics.js';
import { createPgIncomeStatementRepository, type IncomeStatementRepository } from './income-statement.js';
import { createPgMonthlyGoalsRepository, type MonthlyGoalsRepository } from './monthly-goals.js';

export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface OptionalDateRange {
  startDate: string | null;
  endDate: string | null;
}

export interface DashboardRepository extends IncomeStatementRepository, MonthlyGoalsRepository, AnalyticsRepository {
  scoreboard(referenceDate: string): Promise<unknown>;
  crmIndicators(range: OptionalDateRange): Promise<unknown>;
  sales(range: DateRange & { search: string | null }): Promise<unknown>;
  ordersWithSellers(range: DateRange): Promise<unknown>;
  sellersReport(range: DateRange): Promise<unknown>;
  athletesPerformance(): Promise<unknown>;
  athleteAcquisitionSales(athleteId: string | null): Promise<unknown>;
  clientSaleOrders(clientPhone: string): Promise<unknown>;
  salePartnerLinkContext(saleOrderId: string): Promise<unknown>;
  linkSaleToPartnerManual(input: LinkSaleInput): Promise<unknown>;
  toggleLabelPrinted(saleOrderId: number): Promise<{ found: boolean; labelPrintedAt: string | null }>;
  melhorEnvioOrderId(saleOrderId: number): Promise<string | null>;
  topProductsStock(range: DateRange & { limit: number }): Promise<TopProductStock[]>;
}

export interface TopProductStock {
  product_id: number;
  name: string;
  brand: string | null;
  /** Unidades vendidas (vendas pagas) no período. */
  units: number;
  revenue: number;
  stock: number;
  minimum_stock: number;
  /** Unidades vendidas nos últimos 30 dias (base da cobertura). */
  units_30d: number;
  /** Dias que o estoque atual dura no ritmo dos últimos 30 dias; null sem venda em 30 dias. */
  coverage_days: number | null;
}

export interface LinkSaleInput {
  saleOrderId: string;
  partnerId: string;
  notes: string | null;
  override: boolean;
  overrideReason: string | null;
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
    ...createPgIncomeStatementRepository(db),
    ...createPgMonthlyGoalsRepository(db),
    ...createPgAnalyticsRepository(db),

    scoreboard: (referenceDate) =>
      single('select orders."1get_sales_scoreboard"($1::date) as result', [referenceDate]),

    // Mais vendidos do período (vendas pagas) com o estoque de agora e a cobertura no ritmo de 30 dias.
    // Mesma base do "Estoque em risco" (orders.get_crm_indicators): v_paid_sales e stock_balances.
    async topProductsStock({ startDate, endDate, limit }) {
      const { rows } = await db.query(
        `with sold as (
           select soi.product_id,
                  sum(soi.quantity) as units,
                  sum(coalesce(nullif(soi.total_amount, 0), soi.total_price)) as revenue
             from orders.sale_order_items soi
             join orders.v_paid_sales ps on ps.sale_order_id = soi.sale_order_id
            where ps.sale_date between $1::date and $2::date
            group by soi.product_id
         ), last30 as (
           select soi.product_id, sum(soi.quantity) as units_30d
             from orders.sale_order_items soi
             join orders.v_paid_sales ps on ps.sale_order_id = soi.sale_order_id
            where ps.sale_date >= current_date - 30
            group by soi.product_id
         )
         select p.id::int as product_id,
                coalesce(p.public_name, p.short_name, p.name) as name,
                b.name as brand,
                sold.units::float8 as units,
                round(sold.revenue, 2)::float8 as revenue,
                coalesce(sb.quantity, 0)::float8 as stock,
                coalesce(p.minimum_stock, 0)::float8 as minimum_stock,
                coalesce(l.units_30d, 0)::float8 as units_30d,
                case when coalesce(l.units_30d, 0) > 0
                     then round(coalesce(sb.quantity, 0) / (l.units_30d / 30.0), 0)::float8
                end as coverage_days
           from sold
           join catalog.products p on p.id = sold.product_id
           left join last30 l on l.product_id = p.id
           left join inventory.stock_balances sb on sb.product_id = p.id
           left join catalog.brands b on b.id = p.brand_id
          where not p.is_service
          order by sold.units desc, sold.revenue desc
          limit $3`,
        [startDate, endDate, limit],
      );
      return rows as TopProductStock[];
    },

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

    athleteAcquisitionSales: (athleteId) =>
      list(
        "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_athlete_acquisition_sales($1) t",
        [athleteId],
      ),

    clientSaleOrders: (clientPhone) =>
      list(
        "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_client_sale_orders($1) t",
        [clientPhone],
      ),

    salePartnerLinkContext: (saleOrderId) =>
      single('select contacts.get_sale_partner_link_context($1) as result', [saleOrderId]),

    // Grava pela função existente, que valida parceiro, venda paga e override por conta própria.
    linkSaleToPartnerManual: ({ saleOrderId, partnerId, notes, override, overrideReason }) =>
      single('select contacts.link_sale_to_partner_manual($1, $2, $3, $4, $5) as result', [
        saleOrderId,
        partnerId,
        notes,
        override,
        overrideReason,
      ]),

    async melhorEnvioOrderId(saleOrderId) {
      const { rows } = await db.query(
        'select melhor_envio_order_id from orders.get_melhor_envio_order_id_by_sale_order_id($1::bigint)',
        [saleOrderId],
      );
      return rows[0]?.melhor_envio_order_id ?? null;
    },

    async toggleLabelPrinted(saleOrderId) {
      try {
        const result = await single('select orders.toggle_label_printed($1::bigint) as result', [saleOrderId]);
        return { found: true, labelPrintedAt: result ? new Date(result as string | Date).toISOString() : null };
      } catch (error) {
        // A função lança quando o pedido não tem rastreio cadastrado.
        if (isRaisedException(error)) return { found: false, labelPrintedAt: null };
        throw error;
      }
    },
  };
}
