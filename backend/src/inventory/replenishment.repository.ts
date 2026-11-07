import type { Pool } from 'pg';
import type { ReplenishmentRaw, StockParams } from './replenishment.js';

const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';

export interface CostLayerRow {
  id: number;
  source: 'opening' | 'purchase' | 'return' | 'adjustment';
  layer_date: string;
  quantity: number;
  remaining: number;
  unit_cost: number;
  purchase_order_id: number | null;
}

export interface ReplenishmentRepository {
  rows(today: string): Promise<ReplenishmentRaw[]>;
  saveParams(productId: number, params: StockParams, userId: string): Promise<boolean>;
  layers(productId: number): Promise<CostLayerRow[]>;
  /** Saídas sem camada (RN-65) e erros do gatilho, para conferência. */
  flagged(): Promise<{ flagged_items: number; errors: number }>;
}

export function createPgReplenishmentRepository(db: Pick<Pool, 'query'>): ReplenishmentRepository {
  return {
    async rows(today) {
      const { rows } = await db.query<ReplenishmentRaw>(
        `with sold as (
           select soi.product_id, sum(soi.quantity) as qty
             from orders.v_paid_sales v
             join orders.sale_order_items soi on soi.sale_order_id = v.sale_order_id
            where v.sale_date > $1::date - 30 and v.sale_date <= $1::date
            group by soi.product_id
         ), transit as (
           select poi.product_id, sum(poi.quantity - poi.received_quantity) as qty
             from orders.purchase_order_items poi
             join orders.purchase_orders po on po.id = poi.purchase_order_id
            where po.status = 'confirmed'
            group by poi.product_id
         ), layers as (
           select cl.product_id, sum(cl.remaining * cl.unit_cost) as value,
                  (array_agg(cl.unit_cost order by cl.layer_date, cl.id) filter (where cl.remaining > 0))[1] as next_cost
             from inventory.cost_layers cl
            where cl.remaining > 0
            group by cl.product_id
         )
         select p.id::int as product_id, p.name, p.code, b.name as brand_name,
                coalesce(nullif(s.trade_name, ''), s.company_name) as supplier_name, s.lead_time_days,
                coalesce(sb.quantity, 0)::float8 as available, coalesce(t.qty, 0)::float8 as in_transit,
                coalesce(sd.qty, 0)::float8 as sold_30d,
                round(coalesce(l.value, 0), 2)::float8 as stock_value, l.next_cost::float8 as next_cost,
                sp.safety_stock::float8 as safety_stock, sp.coverage_days, sp.min_order::float8 as min_order,
                sp.order_multiple::float8 as order_multiple
           from catalog.products p
           left join catalog.brands b on b.id = p.brand_id
           left join contacts.suppliers s on s.id = p.supplier_id
           left join inventory.stock_balances sb on sb.product_id = p.id
           left join transit t on t.product_id = p.id
           left join sold sd on sd.product_id = p.id
           left join layers l on l.product_id = p.id
           left join inventory.product_stock_params sp on sp.product_id = p.id
          where p.is_active and not p.is_deleted and not p.is_service
          order by p.name`,
        [today],
      );
      return rows;
    },

    async saveParams(productId, params, userId) {
      const { rows } = await db.query(
        `with before as (
           select * from inventory.product_stock_params where product_id = $2
         ), saved as (
           insert into inventory.product_stock_params (product_id, safety_stock, coverage_days, min_order, order_multiple, updated_by, updated_at)
           select $2, $3, $4, $5, $6, $1::uuid, now() where exists (select 1 from catalog.products where id = $2)
           on conflict (product_id) do update
             set safety_stock = excluded.safety_stock, coverage_days = excluded.coverage_days, min_order = excluded.min_order,
                 order_multiple = excluded.order_multiple, updated_by = excluded.updated_by, updated_at = now()
           returning *
         ), logged as (
           ${AUDIT} select $1::uuid, 'inventory', 'edit', 'stock_params', s.product_id::text,
                  jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', to_jsonb(s))
             from saved s
         )
         select product_id from saved`,
        [userId, productId, params.safety_stock, params.coverage_days, params.min_order, params.order_multiple],
      );
      return rows.length > 0;
    },

    async layers(productId) {
      const { rows } = await db.query<CostLayerRow>(
        `select cl.id::int, cl.source, to_char((cl.layer_date at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') as layer_date,
                cl.quantity::float8 as quantity, cl.remaining::float8 as remaining, cl.unit_cost::float8 as unit_cost,
                poi.purchase_order_id::int as purchase_order_id
           from inventory.cost_layers cl
           left join orders.purchase_order_items poi on poi.id = cl.purchase_order_item_id
          where cl.product_id = $1
          order by cl.remaining > 0 desc, cl.layer_date, cl.id
          limit 100`,
        [productId],
      );
      return rows;
    },

    async flagged() {
      const { rows } = await db.query<{ flagged_items: number; errors: number }>(
        `select (select count(*) from orders.sale_order_items where cmv_flagged)::int as flagged_items,
                (select count(*) from inventory.cost_layer_errors)::int as errors`,
      );
      return rows[0];
    },
  };
}
