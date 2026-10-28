import type { Pool } from 'pg';

export type ShipmentStage = 'carted' | 'purchased' | 'generated' | 'saved';

export interface Shipment {
  saleOrderId: string;
  stage: ShipmentStage;
  melhorEnvioOrderId: string;
  carrierRule: string | null;
  selectedQuote: Record<string, unknown> | null;
  trackingCode: string | null;
  data: Record<string, unknown>;
}

/** Dados do pedido para o frete (função existente orders.get_sale_order_shipping_context). */
export interface ShippingContext {
  sender?: Record<string, unknown>;
  client?: Record<string, unknown>;
  delivery_address?: Record<string, unknown>;
  items?: Array<Record<string, unknown>>;
  sale_order?: Record<string, unknown>;
}

export interface ShippingRepository {
  context(saleOrderId: string): Promise<ShippingContext | null>;
  /** Grava o envio no pedido (função existente orders.save_melhor_envio_shipping_response). */
  saveShippingResponse(saleOrderId: string, selectedQuote: unknown, response: unknown): Promise<unknown>;
  /** Envio já registrado no pedido por outro caminho (Hyperflow, venda manual): id no Melhor Envio. */
  existingMelhorEnvioOrder(saleOrderId: string): Promise<string | null>;
  /** Categoria (grupo de produto) de cada produto: id do produto → nome do grupo. */
  productCategories(productIds: string[]): Promise<Map<string, string>>;
  getShipment(saleOrderId: string): Promise<Shipment | null>;
  saveShipment(shipment: Shipment): Promise<void>;
}

interface ShipmentRow {
  sale_order_id: string;
  stage: ShipmentStage;
  melhor_envio_order_id: string;
  carrier_rule: string | null;
  selected_quote: Record<string, unknown> | null;
  tracking_code: string | null;
  data: Record<string, unknown> | null;
}

export function createPgShippingRepository(db: Pick<Pool, 'query'>): ShippingRepository {
  return {
    async context(saleOrderId) {
      const { rows } = await db.query(
        'select orders.get_sale_order_shipping_context(p_sale_order_id => $1::bigint) as result',
        [saleOrderId],
      );
      const result = rows[0]?.result as { data?: ShippingContext } | ShippingContext | null;
      if (!result) return null;
      // A função devolve { data: {...} } (era o corpo lido pela Hyperflow).
      return 'data' in result ? (result.data ?? null) : (result as ShippingContext);
    },

    async saveShippingResponse(saleOrderId, selectedQuote, response) {
      const { rows } = await db.query(
        `select orders.save_melhor_envio_shipping_response(
           p_sale_order_id => $1::bigint, p_selected_quote => $2::jsonb, p_cart_response => $3::jsonb
         ) as result`,
        [saleOrderId, JSON.stringify(selectedQuote), JSON.stringify(response)],
      );
      return rows[0]?.result ?? null;
    },

    async existingMelhorEnvioOrder(saleOrderId) {
      const { rows } = await db.query(
        `select melhor_envio_order_id from orders.sale_order_tracking
          where sale_order_id = $1::bigint and melhor_envio_order_id is not null
          order by id desc limit 1`,
        [saleOrderId],
      );
      return rows[0]?.melhor_envio_order_id ?? null;
    },

    async productCategories(productIds) {
      if (productIds.length === 0) return new Map();
      const { rows } = await db.query(
        `select p.id::text as product_id, nullif(trim(g.name), '') as category
           from catalog.products p
           join catalog.product_groups g on g.id = p.group_id
          where p.id = any($1::bigint[])`,
        [productIds],
      );
      return new Map(rows.filter((row) => row.category).map((row) => [row.product_id, row.category]));
    },

    async getShipment(saleOrderId) {
      const { rows } = await db.query<ShipmentRow>(
        `select sale_order_id::text, stage, melhor_envio_order_id, carrier_rule, selected_quote, tracking_code, data
           from hub.shipments where sale_order_id = $1::bigint`,
        [saleOrderId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        saleOrderId: row.sale_order_id,
        stage: row.stage,
        melhorEnvioOrderId: row.melhor_envio_order_id,
        carrierRule: row.carrier_rule,
        selectedQuote: row.selected_quote,
        trackingCode: row.tracking_code,
        data: row.data ?? {},
      };
    },

    async saveShipment(shipment) {
      await db.query(
        `insert into hub.shipments
           (sale_order_id, stage, melhor_envio_order_id, carrier_rule, selected_quote, tracking_code, data)
         values ($1::bigint, $2, $3, $4, $5::jsonb, $6, $7::jsonb)
         on conflict (sale_order_id) do update
           set stage = excluded.stage, melhor_envio_order_id = excluded.melhor_envio_order_id,
               carrier_rule = excluded.carrier_rule, selected_quote = excluded.selected_quote,
               tracking_code = excluded.tracking_code, data = excluded.data, updated_at = now()`,
        [
          shipment.saleOrderId,
          shipment.stage,
          shipment.melhorEnvioOrderId,
          shipment.carrierRule,
          JSON.stringify(shipment.selectedQuote),
          shipment.trackingCode,
          JSON.stringify(shipment.data),
        ],
      );
    },
  };
}
