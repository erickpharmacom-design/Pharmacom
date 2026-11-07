import type { Pool, PoolClient } from 'pg';
import type { FeeRow, SaleAccount } from './sales.js';

// Fiado: contas a receber, recebimento e correção de vendas antigas (RN-30 a RN-36).
// Enquanto não quitado, o pagamento fica pendente e o pedido "confirmado": fora do faturamento.
// Quitado, o pagamento vira pago na data do último recebimento (receita e CMV nesse mês, RN-31/32).

const SP_DAY = (column: string) => `(${column} at time zone 'America/Sao_Paulo')::date`;
const AT_NOON = (param: string) => `((${param}::date + time '12:00') at time zone 'America/Sao_Paulo')`;
const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';
const RECEIVED = `coalesce((select sum(t.amount) from finance.transactions t
                             where t.reference_type = 'receivable' and t.reference_id = r.id), 0)`;

export interface ReceivableRow {
  id: number;
  sale_order_id: number;
  client_id: number | null;
  client_name: string | null;
  client_phone: string | null;
  seller_name: string | null;
  sale_date: string;
  amount: number;
  received: number;
  last_received_on: string | null;
  due_date: string;
  origin: 'sale' | 'marked';
  settled_on: string | null;
  created_by_email: string | null;
}

export interface Receipt {
  transaction_id: number;
  date: string;
  amount: number;
  account_name: string;
  user_email: string | null;
}

export interface ManualSaleInfo {
  sale_order_id: number;
  client_name: string | null;
  sale_date: string;
  total: number;
  payment_method: string | null;
  client_phone: string | null;
  /** Nomes dos produtos, separados por vírgula. */
  products: string | null;
  /** Por que não pode virar fiado; null se pode. */
  blocker: string | null;
}

export interface FiadoAlert {
  sale_order_id: number;
  client_name: string | null;
  client_phone: string | null;
  sale_date: string;
  due_date: string;
  open_amount: number;
}

export interface ReceivablesRepository {
  /** Em aberto (todas) e quitadas a partir de settledSince. */
  list(settledSince: string): Promise<ReceivableRow[]>;
  receipts(receivableId: number): Promise<Receipt[]>;
  accounts(): Promise<SaleAccount[]>;
  /** settled = quitou com este recebimento. */
  receive(input: { receivable_id: number; account_id: number; amount: number; date: string }, userId: string): Promise<{ settled: boolean }>;
  undoReceipt(transactionId: number, userId: string): Promise<'deleted' | 'not_found'>;
  findManualSale(saleOrderId: number): Promise<ManualSaleInfo | null>;
  /** Vendas manuais por número, telefone, nome do cliente ou produto (até 20). */
  searchManualSales(term: string): Promise<ManualSaleInfo[]>;
  markAsFiado(saleOrderId: number, dueDate: string, userId: string): Promise<'marked' | 'blocked'>;
  /** Atribuição a parceiro depois de quitado (a função só atribui venda paga). Não lança. */
  processAcquisition(saleOrderId: number): Promise<void>;
  fees(): Promise<FeeRow[]>;
  saveFees(accountId: number, method: 'pix' | 'credit_card', rows: Array<{ installments: number; fee_pct: number | null }>, userId: string): Promise<void>;
  /** Fiados em aberto que vencem até a data (inclusive). */
  openDueBy(date: string): Promise<FiadoAlert[]>;
}

const RECEIVABLE_SELECT = `
  select r.id::int, r.sale_order_id::int, so.client_id::int, c.full_name as client_name, c.phone as client_phone,
         s.name as seller_name, to_char(${SP_DAY('so.created_at')}, 'YYYY-MM-DD') as sale_date,
         r.amount::float8 as amount, ${RECEIVED}::float8 as received,
         to_char((select max(${SP_DAY('t.occurred_at')}) from finance.transactions t
                   where t.reference_type = 'receivable' and t.reference_id = r.id), 'YYYY-MM-DD') as last_received_on,
         to_char(r.due_date, 'YYYY-MM-DD') as due_date, r.origin,
         to_char(${SP_DAY('r.settled_at')}, 'YYYY-MM-DD') as settled_on, u.email as created_by_email
    from finance.receivables r
    join orders.sale_orders so on so.id = r.sale_order_id
    left join contacts.clients c on c.id = so.client_id
    left join contacts.sellers s on s.id = so.seller_id
    left join sessions_hub.users u on u.id = r.created_by`;

/** O pedido volta a pendente (fora do faturamento) ou passa a pago na data informada. */
async function setPaid(db: PoolClient, receivableId: number, paidOn: string | null) {
  if (paidOn) {
    await db.query(
      `update orders.abacatepay_payments p
          set status = 'paid', payment_status = 'paid', paid_at = ${AT_NOON('$2')}, processed_at = now(), updated_at = now()
         from finance.receivables r where r.id = $1 and p.id = r.payment_id`,
      [receivableId, paidOn],
    );
    await db.query(
      `update orders.sale_orders so set status = 'paid', updated_at = now()
         from finance.receivables r where r.id = $1 and so.id = r.sale_order_id`,
      [receivableId],
    );
    await db.query('update finance.receivables set settled_at = now() where id = $1', [receivableId]);
  } else {
    await db.query(
      `update orders.abacatepay_payments p
          set status = 'pending', payment_status = 'pending', paid_at = null, processed_at = null, updated_at = now()
         from finance.receivables r where r.id = $1 and p.id = r.payment_id`,
      [receivableId],
    );
    await db.query(
      `update orders.sale_orders so set status = 'confirmed', updated_at = now()
         from finance.receivables r where r.id = $1 and so.id = r.sale_order_id`,
      [receivableId],
    );
    await db.query('update finance.receivables set settled_at = null where id = $1', [receivableId]);
  }
}

type SaleLookupRow = ManualSaleInfo & {
  source: string | null;
  payment_status: string;
  include_delivery: boolean | null;
  has_inflow: boolean;
  has_receivable: boolean;
  so_status: string;
};

// Venda + último pagamento + o que impede virar fiado (RN-35).
const SALE_LOOKUP = `
  select so.id::int as sale_order_id, c.full_name as client_name, c.phone as client_phone,
         to_char((so.created_at at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') as sale_date, so.total_amount::float8 as total,
         p.payment_method, p.request_payload->>'source' as source, p.payment_status, p.include_delivery,
         so.status as so_status,
         (select string_agg(pr.name, ', ' order by soi.id) from orders.sale_order_items soi
            join catalog.products pr on pr.id = soi.product_id where soi.sale_order_id = so.id) as products,
         exists (select 1 from finance.transactions t where t.reference_type = 'sale_payment' and t.reference_id = p.id) as has_inflow,
         exists (select 1 from finance.receivables r where r.sale_order_id = so.id) as has_receivable
    from orders.sale_orders so
    join lateral (
      select * from orders.abacatepay_payments x where x.sale_order_id = so.id order by x.id desc limit 1
    ) p on true
    left join contacts.clients c on c.id = so.client_id`;

const toSaleInfo = (row: SaleLookupRow): ManualSaleInfo => ({
  sale_order_id: row.sale_order_id,
  client_name: row.client_name,
  client_phone: row.client_phone,
  sale_date: row.sale_date,
  total: row.total,
  payment_method: row.payment_method,
  products: row.products,
  blocker: !row.source?.startsWith('manual_sale')
    ? 'Só venda manual pode virar fiado.'
    : row.has_receivable
      ? 'Esta venda já está em contas a receber.'
      : row.include_delivery
        ? 'Venda com entrega não pode virar fiado.'
        : row.payment_status !== 'paid' || row.so_status !== 'paid'
          ? 'A venda não está como paga.'
          : row.has_inflow
            ? 'Esta venda já entrou no caixa de uma conta.'
            : null,
});

/** Fiados em aberto que vencem até a data (inclusive): sino e lembrete diário. */
export async function listOpenFiadoDueBy(db: Pick<Pool, 'query'>, date: string): Promise<FiadoAlert[]> {
  const { rows } = await db.query<FiadoAlert>(
        `select r.sale_order_id::int, c.full_name as client_name, c.phone as client_phone,
                to_char(${SP_DAY('so.created_at')}, 'YYYY-MM-DD') as sale_date, to_char(r.due_date, 'YYYY-MM-DD') as due_date,
                (r.amount - ${RECEIVED})::float8 as open_amount
           from finance.receivables r
           join orders.sale_orders so on so.id = r.sale_order_id
           left join contacts.clients c on c.id = so.client_id
          where r.settled_at is null and r.due_date <= $1::date
          order by r.due_date, r.id`,
        [date],
      );
  return rows;
}

export function createPgReceivablesRepository(pool: Pick<Pool, 'query' | 'connect'>): ReceivablesRepository {
  const transaction = async <T>(fn: (db: PoolClient) => Promise<T>) => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const value = await fn(client);
      await client.query('commit');
      return value;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };

  const repo: ReceivablesRepository = {
    async list(settledSince) {
      const { rows } = await pool.query<ReceivableRow>(
        `${RECEIVABLE_SELECT}
          where r.settled_at is null or ${SP_DAY('r.settled_at')} >= $1::date
          order by r.settled_at is not null, r.due_date, r.id`,
        [settledSince],
      );
      return rows;
    },

    async receipts(receivableId) {
      const { rows } = await pool.query<Receipt>(
        `select t.id::int as transaction_id, to_char(${SP_DAY('t.occurred_at')}, 'YYYY-MM-DD') as date,
                t.amount::float8 as amount, a.name as account_name, u.email as user_email
           from finance.transactions t
           join finance.accounts a on a.id = t.account_id
           left join sessions_hub.users u on u.id = t.user_id
          where t.reference_type = 'receivable' and t.reference_id = $1
          order by t.occurred_at, t.id`,
        [receivableId],
      );
      return rows;
    },

    async accounts() {
      const { rows } = await pool.query<SaleAccount>(
        `select id::int, name, is_active, is_central, to_char(opening_date, 'YYYY-MM-DD') as opening_date
           from finance.accounts order by is_active desc, is_central desc, lower(name)`,
      );
      return rows;
    },

    receive({ receivable_id, account_id, amount, date }, userId) {
      return transaction(async (db) => {
        const { rows } = await db.query<{ amount: number; received: number; sale_order_id: number }>(
          `select r.amount::float8 as amount, ${RECEIVED}::float8 as received, r.sale_order_id::int
             from finance.receivables r where r.id = $1 for update`,
          [receivable_id],
        );
        const current = rows[0];
        await db.query(
          `with created as (
             insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, user_id, occurred_at)
             values ($2, 'in', $3, 'receivable', 'Fiado · venda #' || $5::text, 'receivable', $4, $1::uuid, ${AT_NOON('$6')})
             returning *
           )
           ${AUDIT} select $1::uuid, 'receivables', 'create', 'receivable_receipt', id::text, to_jsonb(created) from created`,
          [userId, account_id, amount, receivable_id, current.sale_order_id, date],
        );
        const settled = Math.round((current.received + amount) * 100) >= Math.round(current.amount * 100);
        // Quitado: receita na data deste recebimento (o último).
        if (settled) await setPaid(db, receivable_id, date);
        return { settled };
      });
    },

    undoReceipt(transactionId, userId) {
      return transaction(async (db) => {
        const { rows } = await db.query<{ receivable_id: number; settled: boolean }>(
          `with removed as (
             delete from finance.transactions where id = $2 and reference_type = 'receivable' returning *
           ), logged as (
             ${AUDIT} select $1::uuid, 'receivables', 'delete', 'receivable_receipt', id::text, to_jsonb(removed) from removed
           )
           select r.id::int as receivable_id, r.settled_at is not null as settled
             from removed x join finance.receivables r on r.id = x.reference_id`,
          [userId, transactionId],
        );
        if (!rows[0]) return 'not_found' as const;
        // Quitado e agora com saldo em aberto: o pedido sai do faturamento de novo.
        if (rows[0].settled) await setPaid(db, rows[0].receivable_id, null);
        return 'deleted' as const;
      });
    },

    async findManualSale(saleOrderId) {
      const { rows } = await pool.query<SaleLookupRow>(`${SALE_LOOKUP} where so.id = $1`, [saleOrderId]);
      return rows[0] ? toSaleInfo(rows[0]) : null;
    },

    async searchManualSales(term) {
      const digits = term.replace(/\D/g, '');
      const text = term.trim();
      // Número da venda, telefone, nome do cliente ou produto. Só vendas manuais, mais recentes primeiro.
      const { rows } = await pool.query<SaleLookupRow>(
        `${SALE_LOOKUP}
          where p.request_payload->>'source' like 'manual_sale%'
            and (
              ($1 <> '' and so.id::text = $1)
              or (length($1) >= 4 and regexp_replace(coalesce(c.phone, ''), '\\D', '', 'g') like '%' || $1 || '%')
              or ($2 <> '' and lower(unaccent(coalesce(c.full_name, ''))) like '%' || lower(unaccent($2)) || '%')
              or ($2 <> '' and exists (
                    select 1 from orders.sale_order_items soi join catalog.products pr on pr.id = soi.product_id
                     where soi.sale_order_id = so.id and lower(unaccent(pr.name)) like '%' || lower(unaccent($2)) || '%'))
            )
          order by (so.id::text = $1) desc, so.created_at desc
          limit 20`,
        [digits, text.length >= 2 && !/^[\d\s()+-]+$/.test(text) ? text : ''],
      );
      // As que podem virar fiado primeiro (mantendo a ordem: número exato e mais recentes).
      const sales = rows.map(toSaleInfo);
      return [...sales.filter((sale) => !sale.blocker), ...sales.filter((sale) => sale.blocker)];
    },

    async markAsFiado(saleOrderId, dueDate, userId) {
      const info = await repo.findManualSale(saleOrderId);
      if (!info || info.blocker) return 'blocked';
      return transaction(async (db) => {
        const { rows } = await db.query<{ id: number; before: unknown }>(
          `select p.id::int, to_jsonb(p) - 'raw_create_response' - 'raw_webhook_response' - 'abacate_items' - 'request_payload' as before
             from orders.abacatepay_payments p where p.sale_order_id = $1 order by p.id desc limit 1 for update`,
          [saleOrderId],
        );
        const paymentId = rows[0].id;
        await db.query(
          `update orders.abacatepay_payments
              set payment_method = 'Fiado', payment_type = 'fiado', status = 'pending', payment_status = 'pending',
                  paid_at = null, processed_at = null, updated_at = now()
            where id = $1`,
          [paymentId],
        );
        await db.query(`update orders.sale_orders set status = 'confirmed', updated_at = now() where id = $1`, [saleOrderId]);
        // RN-35: fica registrado quem marcou e quando (created_by/created_at e auditoria).
        await db.query(
          `with terms as (
             insert into finance.sale_payment_terms (payment_id, sale_order_id, method, created_by)
             values ($2, $3, 'fiado', $1::uuid) on conflict do nothing
           ), created as (
             insert into finance.receivables (sale_order_id, payment_id, amount, due_date, origin, created_by)
             values ($3, $2, $4, $5::date, 'marked', $1::uuid) returning *
           )
           ${AUDIT} select $1::uuid, 'receivables', 'edit', 'sale_marked_fiado', $3::text,
                  jsonb_build_object('receivable', to_jsonb(c), 'payment_before', $6::jsonb) from created c`,
          [userId, paymentId, saleOrderId, info.total, dueDate, JSON.stringify(rows[0].before)],
        );
        return 'marked' as const;
      });
    },

    async processAcquisition(saleOrderId) {
      try {
        await pool.query('select contacts.process_athlete_acquisition_sale($1::text)', [String(saleOrderId)]);
      } catch {
        // Atribuição é informativa; o recebimento já foi gravado.
      }
    },

    async fees() {
      const { rows } = await pool.query<FeeRow>(
        'select account_id::int, method, installments::int, fee_pct::float8 as fee_pct from finance.payment_fees order by account_id, method, installments',
      );
      return rows;
    },

    async saveFees(accountId, method, rows, userId) {
      await pool.query(
        `with input as (
           select x.installments, x.fee_pct from jsonb_to_recordset($4::jsonb) as x(installments int, fee_pct numeric)
         ), before as (
           select coalesce(jsonb_object_agg(installments, fee_pct), '{}'::jsonb) as v
             from finance.payment_fees where account_id = $2 and method = $3
         ), removed as (
           delete from finance.payment_fees f using input i
            where f.account_id = $2 and f.method = $3 and f.installments = i.installments and i.fee_pct is null
         ), saved as (
           insert into finance.payment_fees (account_id, method, installments, fee_pct, updated_by, updated_at)
           select $2, $3, installments, fee_pct, $1::uuid, now() from input where fee_pct is not null
           on conflict (account_id, method, installments) do update
             set fee_pct = excluded.fee_pct, updated_by = excluded.updated_by, updated_at = now()
         )
         ${AUDIT} select $1::uuid, 'goals', 'edit', 'payment_fees', $2::text || ':' || $3,
                jsonb_build_object('before', (select v from before), 'after', (select jsonb_object_agg(installments, fee_pct) from input))`,
        [userId, accountId, method, JSON.stringify(rows)],
      );
    },

    openDueBy: (date) => listOpenFiadoDueBy(pool, date),
  };
  return repo;
}
