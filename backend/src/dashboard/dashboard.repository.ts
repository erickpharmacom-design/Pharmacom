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
  athleteAcquisitionSales(athleteId: string | null): Promise<unknown>;
  clientSaleOrders(clientPhone: string): Promise<unknown>;
  salePartnerLinkContext(saleOrderId: string): Promise<unknown>;
  linkSaleToPartnerManual(input: LinkSaleInput): Promise<unknown>;
  toggleLabelPrinted(saleOrderId: number): Promise<{ found: boolean; labelPrintedAt: string | null }>;
  melhorEnvioOrderId(saleOrderId: number): Promise<string | null>;
}

export interface LinkSaleInput {
  saleOrderId: string;
  partnerId: string;
  notes: string | null;
  override: boolean;
  overrideReason: string | null;
}

// RAISE EXCEPTION sem SQLSTATE explícito chega como P0001.
const isRaisedException = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P0001';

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
