import type { Pool } from 'pg';

// Venda manual: forma de pagamento, conta, parcelas e taxa (RN-20 a RN-23) e fiado (RN-30).
// As funções de venda do banco gravam "Dinheiro, paga"; logo depois, na mesma transação,
// applySaleTerms grava como foi pago de verdade.

export const SALE_METHODS = ['pix', 'credit_card', 'fiado'] as const;
export type SaleMethod = (typeof SALE_METHODS)[number];

export interface SaleTerms {
  method: SaleMethod;
  /** Conta que recebeu (Pix e cartão). */
  account_id: number | null;
  /** Parcelas no cartão (1 nos demais). */
  installments: number;
  /** Vencimento do fiado. */
  due_date: string | null;
}

export interface FeeRow {
  account_id: number;
  method: 'pix' | 'credit_card';
  installments: number;
  fee_pct: number;
}

export interface SaleAccount {
  id: number;
  name: string;
  is_active: boolean;
  is_central: boolean;
  opening_date: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** % da tabela para a conta, forma e parcelas; sem linha = sem taxa. */
export const feePct = (fees: FeeRow[], terms: Pick<SaleTerms, 'method' | 'account_id' | 'installments'>) => {
  if (terms.method === 'fiado' || !terms.account_id) return 0;
  const installments = terms.method === 'credit_card' ? terms.installments : 1;
  return fees.find((fee) => fee.account_id === terms.account_id && fee.method === terms.method && fee.installments === installments)?.fee_pct ?? 0;
};

/** Taxa paga pelo cliente sobre o valor do pedido (RN-21). */
export const feeValue = (orderTotal: number, pct: number) => round2((orderTotal * pct) / 100);

export const METHOD_LABELS: Record<SaleMethod, string> = { pix: 'Pix', credit_card: 'Cartão', fiado: 'Fiado' };

/** Problema nas condições de pagamento; null se ok. */
export function termsProblem(terms: SaleTerms, ctx: { today: string; accounts: SaleAccount[]; includeDelivery: boolean }): string | null {
  if (terms.method === 'fiado') {
    if (ctx.includeDelivery) return 'Fiado só em venda sem entrega.';
    if (!terms.due_date) return 'Informe o vencimento do fiado.';
    if (terms.due_date < ctx.today) return 'O vencimento do fiado não pode ser antes de hoje.';
    return null;
  }
  if (!terms.account_id) return 'Escolha a conta que recebeu.';
  const account = ctx.accounts.find((item) => item.id === terms.account_id);
  if (!account || !account.is_active) return 'Conta não encontrada ou desativada.';
  if (account.opening_date > ctx.today) return `A conta ${account.name} ainda não está aberta.`;
  if (terms.method === 'credit_card' && (terms.installments < 1 || terms.installments > 12)) return 'Parcelas de 1 a 12.';
  return null;
}

const brDate = (iso: string) => iso.split('-').reverse().join('/');
const AUDIT = 'insert into hub.audit_log (user_id, area, action, entity, entity_id, details)';

type Db = Pick<Pool, 'query'>;

/**
 * Grava como a venda manual foi paga. Pix/cartão: forma, taxa e entrada no caixa da conta.
 * Fiado: pagamento volta a pendente, pedido "confirmado" (fora do faturamento) e conta a receber.
 * Idempotente: a mesma venda reenviada não aplica de novo.
 */
export async function applySaleTerms(
  db: Db,
  input: { saleOrderId: string; paymentId: string; terms: SaleTerms; userId: string },
): Promise<'applied' | 'already' | 'not_manual'> {
  const { rows } = await db.query<{ source: string | null; total: number; has_terms: boolean }>(
    `select p.request_payload->>'source' as source, so.total_amount::float8 as total,
            exists (select 1 from finance.sale_payment_terms t where t.payment_id = p.id) as has_terms
       from orders.abacatepay_payments p
       join orders.sale_orders so on so.id = p.sale_order_id
      where p.id = $1 and p.sale_order_id = $2
      for update of p`,
    [input.paymentId, input.saleOrderId],
  );
  const payment = rows[0];
  if (!payment || !payment.source?.startsWith('manual_sale')) return 'not_manual';
  if (payment.has_terms) return 'already';

  const { terms } = input;
  if (terms.method === 'fiado') {
    await db.query(
      `update orders.abacatepay_payments
          set payment_method = 'Fiado', payment_type = 'fiado', status = 'pending', payment_status = 'pending',
              paid_at = null, processed_at = null, updated_at = now()
        where id = $1`,
      [input.paymentId],
    );
    await db.query(
      `update orders.sale_orders
          set status = 'confirmed', updated_at = now(),
              notes = replace(coalesce(notes, ''), 'Pagamento: Dinheiro', 'Pagamento: Fiado (vence ' || $2 || ')')
        where id = $1`,
      [input.saleOrderId, brDate(terms.due_date!)],
    );
    await db.query(
      `with terms as (
         insert into finance.sale_payment_terms (payment_id, sale_order_id, method, created_by)
         values ($2, $3, 'fiado', $1::uuid) returning *
       ), created as (
         insert into finance.receivables (sale_order_id, payment_id, amount, due_date, origin, created_by)
         values ($3, $2, $4, $5::date, 'sale', $1::uuid) returning *
       )
       ${AUDIT} select $1::uuid, 'receivables', 'create', 'receivable', id::text, to_jsonb(created) from created`,
      [input.userId, input.paymentId, input.saleOrderId, payment.total, terms.due_date],
    );
    return 'applied';
  }

  const installments = terms.method === 'credit_card' ? terms.installments : 1;
  const { rows: feeRows } = await db.query<{ fee_pct: number }>(
    'select fee_pct::float8 as fee_pct from finance.payment_fees where account_id = $1 and method = $2 and installments = $3',
    [terms.account_id, terms.method, installments],
  );
  const pct = feeRows[0]?.fee_pct ?? 0;
  const fee = feeValue(payment.total, pct);
  const label = terms.method === 'pix' ? 'Pix' : `Cartão ${installments}x`;

  await db.query(
    `update orders.abacatepay_payments
        set payment_method = $2, payment_type = $2, fee_value = $3, updated_at = now()
      where id = $1`,
    [input.paymentId, terms.method, fee],
  );
  await db.query(
    `update orders.sale_orders
        set payment_fee_value = $2, updated_at = now(),
            notes = replace(coalesce(notes, ''), 'Pagamento: Dinheiro', 'Pagamento: ' || $3)
      where id = $1`,
    [input.saleOrderId, fee, label],
  );
  // RN-23: entrada pelo valor do pedido (a taxa é do cliente).
  await db.query(
    `with terms as (
       insert into finance.sale_payment_terms (payment_id, sale_order_id, method, account_id, installments, fee_pct, fee_value, created_by)
       values ($2, $3, $4, $5, $6, $7, $8, $1::uuid) returning *
     ), inflow as (
       insert into finance.transactions (account_id, transaction_type, amount, category, description, reference_type, reference_id, user_id, occurred_at)
       values ($5, 'in', $9, 'sale', 'Venda #' || $3 || ' · ' || $10, 'sale_payment', $2, $1::uuid, now())
       on conflict do nothing
       returning *
     )
     ${AUDIT} select $1::uuid, 'orders', 'create', 'sale_payment_terms', $2::text, to_jsonb(t) from terms t`,
    [input.userId, input.paymentId, input.saleOrderId, terms.method, terms.account_id, installments, pct, fee, payment.total, label],
  );
  return 'applied';
}

/** Corpo de payment_terms nas rotas de venda manual. Sem ele, a venda segue como antes ("Dinheiro"). */
export const saleTermsSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      required: ['method'],
      properties: {
        method: { type: 'string', enum: [...SALE_METHODS] },
        account_id: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 1 }] },
        installments: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 1, maximum: 12 }] },
        due_date: { anyOf: [{ type: 'null' }, { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }] },
      },
    },
  ],
};

export type SaleTermsBody = { method: SaleMethod; account_id?: number | null; installments?: number | null; due_date?: string | null } | null | undefined;

export const toSaleTerms = (body: SaleTermsBody): SaleTerms | null =>
  body
    ? {
        method: body.method,
        account_id: body.method === 'fiado' ? null : (body.account_id ?? null),
        installments: body.method === 'credit_card' ? (body.installments ?? 1) : 1,
        due_date: body.method === 'fiado' ? (body.due_date ?? null) : null,
      }
    : null;

export const todayInSaoPaulo = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

export interface SaleTermsService {
  /** Problema nas condições; null se ok. */
  problem(terms: SaleTerms, includeDelivery: boolean): Promise<string | null>;
  apply: typeof applySaleTerms;
  /** Executa fn numa transação (a venda e a forma de pagamento juntas). */
  transaction<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

export function createSaleTermsService(pool: Pick<Pool, 'query' | 'connect'>, now: () => Date = () => new Date()): SaleTermsService {
  return {
    async problem(terms, includeDelivery) {
      const { rows } = await pool.query<SaleAccount>(
        `select id::int, name, is_active, is_central, to_char(opening_date, 'YYYY-MM-DD') as opening_date from finance.accounts`,
      );
      return termsProblem(terms, { today: todayInSaoPaulo(now()), accounts: rows, includeDelivery });
    },
    apply: applySaleTerms,
    async transaction(fn) {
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
    },
  };
}
