import type { Pool } from 'pg';

export interface ProcessedPayment {
  success?: boolean;
  duplicate?: boolean;
  already_processed?: boolean;
  payment_id?: string | number | null;
  sale_order_id?: string | number | null;
  stock_deducted?: boolean;
  [key: string]: unknown;
}

/** Pagamento criado junto com o link (orders.abacatepay_payments, usada também pela InfinitePay). */
export interface ExpectedPayment {
  paymentId: string;
  saleOrderId: string;
  /** Total esperado, em reais. */
  totalAmount: number;
  status: string;
}

export interface PaymentsRepository {
  /** Pagamento do link cujo order_nsu é este; null se não existe. */
  findPayment(orderNsu: string): Promise<ExpectedPayment | null>;
  /** Guarda o corpo bruto do webhook; false se o mesmo evento já tinha chegado. */
  saveWebhookEvent(provider: string, eventKey: string, payload: unknown): Promise<boolean>;
  /**
   * Marca o pedido como pago e baixa o estoque (função existente, idempotente pelo id do evento).
   * Apesar do nome, é a mesma função que a Hyperflow usava para a InfinitePay.
   */
  processPayment(payload: Record<string, unknown>): Promise<ProcessedPayment | null>;
  setPaymentMethod(paymentId: string, method: string): Promise<void>;
  /**
   * Entrada no caixa da InfinitePay pelo valor do pedido (RN-24). Idempotente: o índice único
   * de (reference_type, reference_id) impede a segunda entrada do mesmo pagamento.
   */
  recordLinkInflow?(paymentId: string): Promise<boolean>;
}

export function createPgPaymentsRepository(db: Pick<Pool, 'query'>): PaymentsRepository {
  return {
    async findPayment(orderNsu) {
      const { rows } = await db.query(
        `select id::text, sale_order_id::text, total_amount, status
           from orders.abacatepay_payments
          where external_id = $1 or abacate_payment_id = $1
          order by id desc
          limit 1`,
        [orderNsu],
      );
      const row = rows[0];
      return row
        ? { paymentId: row.id, saleOrderId: row.sale_order_id, totalAmount: Number(row.total_amount), status: row.status }
        : null;
    },

    async saveWebhookEvent(provider, eventKey, payload) {
      const { rowCount } = await db.query(
        `insert into hub.webhook_events (provider, event_key, payload) values ($1, $2, $3::jsonb)
         on conflict (provider, event_key) do nothing`,
        [provider, eventKey, JSON.stringify(payload)],
      );
      return (rowCount ?? 0) > 0;
    },

    async processPayment(payload) {
      const { rows } = await db.query('select orders.process_abacatepay_webhook(p_payload => $1::jsonb) as result', [
        JSON.stringify(payload),
      ]);
      return (rows[0]?.result as ProcessedPayment | null) ?? null;
    },

    async setPaymentMethod(paymentId, method) {
      // A função acima não conhece os métodos da InfinitePay: grava à parte (igual à Hyperflow).
      await db.query('update orders.abacatepay_payments set payment_type = $2, payment_method = $2 where id = $1', [
        paymentId,
        method,
      ]);
    },

    async recordLinkInflow(paymentId) {
      const { rowCount } = await db.query(
        `insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, occurred_at)
         select a.id, 'in', so.total_amount, 'sale', 'Venda #' || so.id || ' · link de pagamento', 'sale_payment', p.id, coalesce(p.paid_at, now())
           from orders.abacatepay_payments p
           join orders.sale_orders so on so.id = p.sale_order_id
           join finance.accounts a on lower(a.name) = 'infinitepay' and a.is_active
          where p.id = $1 and p.payment_status = 'paid' and so.total_amount > 0
         on conflict do nothing`,
        [paymentId],
      );
      return (rowCount ?? 0) > 0;
    },
  };
}
