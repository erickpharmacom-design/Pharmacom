import type { Pool, PoolClient } from 'pg';
import type { Currency, FreightMode, PricedItem, PurchaseInput } from './purchases.js';

// Compras (RN-50 a RN-57). O pagamento vira despesa paga na categoria Compra de estoque (uma para o
// fornecedor e outra para o freteiro); o recebimento dá entrada no estoque pela movimentação
// 'purchase_order_item', e o gatilho de camadas (PEPS) cria a camada com o custo final do item.

const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';
const AT_NOON = (param: string) => `((${param}::date + time '12:00') at time zone 'America/Sao_Paulo')`;

export type PurchaseStatus = 'draft' | 'confirmed' | 'received' | 'cancelled';

export interface PurchaseRow {
  id: number;
  supplier_id: number;
  supplier_name: string;
  order_date: string;
  status: PurchaseStatus;
  currency: Currency;
  exchange_rate: number | null;
  exchange_rate_source: 'ptax' | 'manual' | null;
  freight_supplier_id: number | null;
  freight_supplier_name: string | null;
  freight_mode: FreightMode | null;
  freight_value: number | null;
  expected_delivery: string | null;
  paid_on: string | null;
  payment_account_id: number | null;
  payment_account_name: string | null;
  received_on: string | null;
  notes: string | null;
  items_count: number;
  quantity: number;
  received_quantity: number;
  /** Soma de quantidade × custo final (mercadoria + frete), em reais. */
  total_brl: number;
  /** Custo final do que ainda não chegou (em trânsito, RN-57). */
  open_brl: number;
  created_by_email: string | null;
}

export interface PurchaseItemRow {
  id: number;
  product_id: number;
  product_name: string;
  product_code: string;
  quantity: number;
  unit_price: number;
  freight_share: number;
  final_unit_cost: number;
  received_quantity: number;
}

export interface PurchasePayment {
  expense_id: number;
  description: string;
  counterparty: string | null;
  amount: number;
  account_name: string | null;
  paid_on: string | null;
}

export interface PurchaseDetail {
  purchase: PurchaseRow;
  items: PurchaseItemRow[];
  payments: PurchasePayment[];
}

export interface SupplierOption {
  id: number;
  name: string;
  supplier_kind: 'supplier' | 'freight';
  lead_time_days: number | null;
  is_active: boolean;
}

export interface PaymentAccount {
  id: number;
  name: string;
  is_active: boolean;
  opening_date: string;
}

export interface InTransitRow {
  product_id: number;
  quantity: number;
}

export interface PayInput {
  account_id: number;
  date: string;
  /** Mercadoria e frete em reais (calculados pela rota). */
  goods_brl: number;
  freight_brl: number;
}

export interface ReceiveInput {
  date: string;
  items: Array<{ item_id: number; quantity: number }>;
}

export interface PurchasesRepository {
  list(): Promise<PurchaseRow[]>;
  get(id: number): Promise<PurchaseDetail | null>;
  suppliers(): Promise<SupplierOption[]>;
  accounts(): Promise<PaymentAccount[]>;
  create(input: PurchaseInput, items: PricedItem[], userId: string): Promise<number>;
  update(id: number, input: PurchaseInput, items: PricedItem[], userId: string): Promise<'updated' | 'not_found' | 'not_draft'>;
  remove(id: number, userId: string): Promise<'deleted' | 'not_found' | 'not_draft'>;
  pay(id: number, input: PayInput, userId: string): Promise<'paid' | 'not_found' | 'not_draft'>;
  undoPayment(id: number, userId: string): Promise<'undone' | 'not_found' | 'not_paid' | 'has_receipts'>;
  receive(id: number, input: ReceiveInput, userId: string): Promise<'received' | 'partial' | 'not_found' | 'not_paid' | 'too_much'>;
  inTransit(): Promise<InTransitRow[]>;
  saveSupplierTerms(id: number, kind: 'supplier' | 'freight', leadTimeDays: number | null, userId: string): Promise<boolean>;
}

const SUPPLIER_NAME = (alias: string) => `coalesce(nullif(${alias}.trade_name, ''), ${alias}.company_name)`;

const PURCHASE_SELECT = `
  select po.id::int, po.supplier_id::int, ${SUPPLIER_NAME('s')} as supplier_name,
         to_char(po.order_date, 'YYYY-MM-DD') as order_date, po.status, po.currency,
         po.exchange_rate::float8 as exchange_rate, po.exchange_rate_source,
         po.freight_supplier_id::int, ${SUPPLIER_NAME('fs')} as freight_supplier_name,
         po.freight_mode, po.freight_value::float8 as freight_value,
         to_char(po.expected_delivery, 'YYYY-MM-DD') as expected_delivery,
         to_char(po.paid_on, 'YYYY-MM-DD') as paid_on, po.payment_account_id::int, a.name as payment_account_name,
         to_char(po.received_on, 'YYYY-MM-DD') as received_on, po.notes,
         coalesce(i.items_count, 0)::int as items_count, coalesce(i.quantity, 0)::float8 as quantity,
         coalesce(i.received_quantity, 0)::float8 as received_quantity, coalesce(i.total_brl, 0)::float8 as total_brl,
         coalesce(i.open_brl, 0)::float8 as open_brl, u.email as created_by_email
    from orders.purchase_orders po
    join contacts.suppliers s on s.id = po.supplier_id
    left join contacts.suppliers fs on fs.id = po.freight_supplier_id
    left join finance.accounts a on a.id = po.payment_account_id
    left join sessions_hub.users u on u.id = po.created_by
    left join lateral (
      select count(*) as items_count, sum(poi.quantity) as quantity, sum(poi.received_quantity) as received_quantity,
             round(sum(poi.quantity * coalesce(poi.final_unit_cost, poi.unit_cost)), 2) as total_brl,
             round(sum((poi.quantity - poi.received_quantity) * coalesce(poi.final_unit_cost, poi.unit_cost)), 2) as open_brl
        from orders.purchase_order_items poi where poi.purchase_order_id = po.id
    ) i on true`;

async function inTransaction<T>(db: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const insertItems = (client: Pick<Pool, 'query'>, purchaseId: number, items: PricedItem[]) =>
  client.query(
    `insert into orders.purchase_order_items (purchase_order_id, product_id, quantity, unit_price, freight_share, final_unit_cost, unit_cost)
     select $1, x.product_id, x.quantity, x.unit_price, x.freight_share, x.final_unit_cost, round(x.final_unit_cost, 2)
       from jsonb_to_recordset($2::jsonb) as x(product_id bigint, quantity numeric, unit_price numeric, freight_share numeric, final_unit_cost numeric)`,
    [purchaseId, JSON.stringify(items)],
  );

const headerParams = (input: PurchaseInput) => [
  input.supplier_id,
  input.order_date,
  input.currency,
  input.currency === 'USD' ? input.exchange_rate : null,
  input.currency === 'USD' ? input.exchange_rate_source : null,
  input.freight_supplier_id,
  input.freight_supplier_id ? input.freight_mode : null,
  input.freight_supplier_id ? input.freight_value : null,
  input.expected_delivery,
  input.notes,
];

export function createPgPurchasesRepository(db: Pool): PurchasesRepository {
  const get = async (id: number, client: Pick<Pool, 'query'> = db): Promise<PurchaseDetail | null> => {
    const { rows } = await client.query<PurchaseRow>(`${PURCHASE_SELECT} where po.id = $1`, [id]);
    if (!rows[0]) return null;
    const [items, payments] = await Promise.all([
      client.query<PurchaseItemRow>(
        `select poi.id::int, poi.product_id::int, p.name as product_name, p.code as product_code,
                poi.quantity::float8 as quantity, coalesce(poi.unit_price, poi.unit_cost)::float8 as unit_price,
                poi.freight_share::float8 as freight_share, coalesce(poi.final_unit_cost, poi.unit_cost)::float8 as final_unit_cost,
                poi.received_quantity::float8 as received_quantity
           from orders.purchase_order_items poi
           join catalog.products p on p.id = poi.product_id
          where poi.purchase_order_id = $1
          order by poi.id`,
        [id],
      ),
      client.query<PurchasePayment>(
        `select e.id::int as expense_id, e.description, e.counterparty, e.amount::float8 as amount, a.name as account_name,
                (select to_char(max((t.occurred_at at time zone 'America/Sao_Paulo')::date), 'YYYY-MM-DD')
                   from finance.transactions t where t.reference_type = 'expense' and t.reference_id = e.id) as paid_on
           from finance.expenses e
           left join finance.accounts a on a.id = e.account_id
          where e.purchase_order_id = $1
          order by e.id`,
        [id],
      ),
    ]);
    return { purchase: rows[0], items: items.rows, payments: payments.rows };
  };

  return {
    async list() {
      const { rows } = await db.query<PurchaseRow>(
        `${PURCHASE_SELECT} where po.status <> 'cancelled' order by po.order_date desc, po.id desc limit 500`,
      );
      return rows;
    },

    get: (id) => get(id),

    async suppliers() {
      const { rows } = await db.query<SupplierOption>(
        `select s.id::int, ${SUPPLIER_NAME('s')} as name, s.supplier_kind, s.lead_time_days, s.is_active
           from contacts.suppliers s order by 2`,
      );
      return rows;
    },

    async accounts() {
      const { rows } = await db.query<PaymentAccount>(
        `select id::int, name, is_active, to_char(opening_date, 'YYYY-MM-DD') as opening_date
           from finance.accounts order by is_central desc, name`,
      );
      return rows;
    },

    async create(input, items, userId) {
      return inTransaction(db, async (client) => {
        const { rows } = await client.query<{ id: number }>(
          `insert into orders.purchase_orders (supplier_id, order_date, currency, exchange_rate, exchange_rate_source,
                                               freight_supplier_id, freight_mode, freight_value, expected_delivery, notes,
                                               status, created_by, updated_by)
           values ($1, $2::date, $3, $4, $5, $6, $7, $8, $9::date, $10, 'draft', $11::uuid, $11::uuid)
           returning id::int`,
          [...headerParams(input), userId],
        );
        const id = rows[0].id;
        await insertItems(client, id, items);
        await client.query(`${AUDIT} values ($1::uuid, 'purchases', 'create', 'purchase_order', $2::text, $3::jsonb)`, [
          userId,
          id,
          JSON.stringify({ ...input, items }),
        ]);
        return id;
      });
    },

    async update(id, input, items, userId) {
      return inTransaction(db, async (client) => {
        const { rows } = await client.query<{ status: PurchaseStatus }>(
          'select status from orders.purchase_orders where id = $1 for update',
          [id],
        );
        if (!rows[0]) return 'not_found';
        if (rows[0].status !== 'draft') return 'not_draft';
        const before = await get(id, client);
        await client.query(
          `update orders.purchase_orders
              set supplier_id = $1, order_date = $2::date, currency = $3, exchange_rate = $4, exchange_rate_source = $5,
                  freight_supplier_id = $6, freight_mode = $7, freight_value = $8, expected_delivery = $9::date, notes = $10,
                  updated_by = $11::uuid, updated_at = now()
            where id = $12`,
          [...headerParams(input), userId, id],
        );
        await client.query('delete from orders.purchase_order_items where purchase_order_id = $1', [id]);
        await insertItems(client, id, items);
        await client.query(`${AUDIT} values ($1::uuid, 'purchases', 'edit', 'purchase_order', $2::text, $3::jsonb)`, [
          userId,
          id,
          JSON.stringify({ before, after: { ...input, items } }),
        ]);
        return 'updated';
      });
    },

    async remove(id, userId) {
      return inTransaction(db, async (client) => {
        const { rows } = await client.query<{ status: PurchaseStatus }>(
          'select status from orders.purchase_orders where id = $1 for update',
          [id],
        );
        if (!rows[0]) return 'not_found';
        if (rows[0].status !== 'draft') return 'not_draft';
        const before = await get(id, client);
        await client.query('delete from orders.purchase_orders where id = $1', [id]);
        await client.query(`${AUDIT} values ($1::uuid, 'purchases', 'delete', 'purchase_order', $2::text, $3::jsonb)`, [
          userId,
          id,
          JSON.stringify(before),
        ]);
        return 'deleted';
      });
    },

    async pay(id, input, userId) {
      return inTransaction(db, async (client) => {
        const { rows } = await client.query<{ status: PurchaseStatus; supplier: string; freighter: string | null }>(
          `select po.status, ${SUPPLIER_NAME('s')} as supplier, ${SUPPLIER_NAME('fs')} as freighter
             from orders.purchase_orders po
             join contacts.suppliers s on s.id = po.supplier_id
             left join contacts.suppliers fs on fs.id = po.freight_supplier_id
            where po.id = $1 for update of po`,
          [id],
        );
        if (!rows[0]) return 'not_found';
        if (rows[0].status !== 'draft') return 'not_draft';
        const outflows = [
          { description: `Compra #${id} · ${rows[0].supplier}`, counterparty: rows[0].supplier, amount: input.goods_brl },
          { description: `Frete da compra #${id} · ${rows[0].freighter ?? 'freteiro'}`, counterparty: rows[0].freighter, amount: input.freight_brl },
        ].filter((outflow) => outflow.amount > 0);
        for (const outflow of outflows) {
          await client.query(
            `with expense as (
               insert into finance.expenses (description, category, amount, competence_month, due_date, counterparty, account_id,
                                             cost_type, is_acquisition_cost, purchase_order_id, created_by, updated_by)
               values ($2, 'inventory', $3, date_trunc('month', $4::date)::date, $4::date, $5, $6, 'variable', false, $7, $1::uuid, $1::uuid)
               returning *
             ), paid as (
               insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, user_id, occurred_at)
               select $6, 'out', e.amount, 'expense', e.description, 'expense', e.id, $1::uuid, ${AT_NOON('$4')} from expense e
               returning *
             )
             ${AUDIT} select $1::uuid, 'purchases', 'create', 'purchase_payment', p.id::text, to_jsonb(p) from paid p`,
            [userId, outflow.description, outflow.amount, input.date, outflow.counterparty, input.account_id, id],
          );
        }
        await client.query(
          `update orders.purchase_orders
              set status = 'confirmed', paid_on = $2::date, payment_account_id = $3, updated_by = $4::uuid, updated_at = now()
            where id = $1`,
          [id, input.date, input.account_id, userId],
        );
        return 'paid';
      });
    },

    async undoPayment(id, userId) {
      return inTransaction(db, async (client) => {
        const { rows } = await client.query<{ status: PurchaseStatus; received: number }>(
          `select po.status, coalesce((select sum(received_quantity) from orders.purchase_order_items where purchase_order_id = po.id), 0)::float8 as received
             from orders.purchase_orders po where po.id = $1 for update`,
          [id],
        );
        if (!rows[0]) return 'not_found';
        if (rows[0].status !== 'confirmed') return rows[0].status === 'received' ? 'has_receipts' : 'not_paid';
        if (rows[0].received > 0) return 'has_receipts';
        await client.query(
          `with removed as (
             delete from finance.transactions t
              using finance.expenses e
              where t.reference_type = 'expense' and t.reference_id = e.id and e.purchase_order_id = $2
             returning t.*
           )
           ${AUDIT} select $1::uuid, 'purchases', 'delete', 'purchase_payment', r.id::text, to_jsonb(r) from removed r`,
          [userId, id],
        );
        await client.query('delete from finance.expenses where purchase_order_id = $1', [id]);
        await client.query(
          `update orders.purchase_orders
              set status = 'draft', paid_on = null, payment_account_id = null, updated_by = $2::uuid, updated_at = now()
            where id = $1`,
          [id, userId],
        );
        return 'undone';
      });
    },

    async receive(id, input, userId) {
      return inTransaction(db, async (client) => {
        const { rows } = await client.query<{ status: PurchaseStatus }>(
          'select status from orders.purchase_orders where id = $1 for update',
          [id],
        );
        if (!rows[0]) return 'not_found';
        if (rows[0].status !== 'confirmed') return 'not_paid';
        const { rows: items } = await client.query<{ id: number; product_id: number; open: number; final_unit_cost: number }>(
          `select id::int, product_id::int, (quantity - received_quantity)::float8 as open,
                  coalesce(final_unit_cost, unit_cost)::float8 as final_unit_cost
             from orders.purchase_order_items where purchase_order_id = $1`,
          [id],
        );
        const byId = new Map(items.map((item) => [item.id, item]));
        if (input.items.some((line) => !byId.has(line.item_id) || line.quantity > byId.get(line.item_id)!.open + 1e-9)) return 'too_much';
        for (const line of input.items.filter((item) => item.quantity > 0)) {
          const item = byId.get(line.item_id)!;
          await client.query(
            `select inventory.create_stock_movement(
                p_product_id => $1::bigint,
                p_movement_type_id => (select id from inventory.movement_types where code = 'purchase'),
                p_quantity => $2::numeric,
                p_unit_cost => round($3::numeric, 2),
                p_reference_type => 'purchase_order_item',
                p_reference_id => $4::bigint,
                p_notes => $5,
                p_moved_at => ${AT_NOON('$6')},
                p_user_id => $7::uuid)`,
            [item.product_id, line.quantity, item.final_unit_cost, item.id, `Compra #${id}`, input.date, userId],
          );
          await client.query('update orders.purchase_order_items set received_quantity = received_quantity + $2 where id = $1', [
            item.id,
            line.quantity,
          ]);
        }
        const { rows: left } = await client.query<{ open: number }>(
          'select coalesce(sum(quantity - received_quantity), 0)::float8 as open from orders.purchase_order_items where purchase_order_id = $1',
          [id],
        );
        const done = left[0].open <= 1e-9;
        await client.query(
          `update orders.purchase_orders
              set status = case when $2 then 'received' else status end,
                  received_on = case when $2 then $3::date else received_on end,
                  updated_by = $4::uuid, updated_at = now()
            where id = $1`,
          [id, done, input.date, userId],
        );
        await client.query(`${AUDIT} values ($1::uuid, 'purchases', 'create', 'purchase_receipt', $2::text, $3::jsonb)`, [
          userId,
          id,
          JSON.stringify(input),
        ]);
        return done ? 'received' : 'partial';
      });
    },

    async inTransit() {
      const { rows } = await db.query<InTransitRow>(
        `select poi.product_id::int, sum(poi.quantity - poi.received_quantity)::float8 as quantity
           from orders.purchase_order_items poi
           join orders.purchase_orders po on po.id = poi.purchase_order_id
          where po.status = 'confirmed' and poi.quantity > poi.received_quantity
          group by poi.product_id`,
      );
      return rows;
    },

    async saveSupplierTerms(id, kind, leadTimeDays, userId) {
      const { rows } = await db.query(
        `with before as (
           select supplier_kind, lead_time_days from contacts.suppliers where id = $2
         ), updated as (
           update contacts.suppliers set supplier_kind = $3, lead_time_days = $4, updated_at = now() where id = $2
           returning id, supplier_kind, lead_time_days
         ), logged as (
           ${AUDIT} select $1::uuid, 'suppliers', 'edit', 'supplier_terms', u.id::text,
                  jsonb_build_object('before', (select to_jsonb(b) from before b), 'after', to_jsonb(u))
             from updated u
         )
         select id from updated`,
        [userId, id, kind, leadTimeDays],
      );
      return rows.length > 0;
    },
  };
}
