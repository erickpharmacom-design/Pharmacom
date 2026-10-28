import type { Pool } from 'pg';
import type { JobQueue } from '../jobs/job-queue.js';
import { CREATE_LABEL_JOB, labelJobKey } from './create-label.job.js';

export type RetryLabelResult =
  | { status: 'not_paid' }
  /** Tarefa que tinha falhado voltou para a fila; lastError diz por que falhou antes. */
  | { status: 'requeued'; lastError: string | null }
  /** Pedido sem tarefa de etiqueta (ex.: pago pela Hyperflow): uma nova foi criada. */
  | { status: 'queued' }
  | { status: 'in_progress' }
  | { status: 'already_done' };

export type RetryLabel = (saleOrderId: string) => Promise<RetryLabelResult>;

/** Mesmo critério de "pago" do painel (orders.get_sales_dashboard). */
export function createPgPaidCheck(db: Pick<Pool, 'query'>) {
  return async (saleOrderId: string): Promise<boolean> => {
    const { rows } = await db.query(
      `select 1
         from orders.sale_orders so
         join orders.abacatepay_payments p on p.sale_order_id = so.id
        where so.id = $1::bigint
          and so.status <> 'cancelled'
          and p.payment_status = 'paid'
          and p.processed_at is not null
        limit 1`,
      [saleOrderId],
    );
    return rows.length > 0;
  };
}

/**
 * Reprocessa a etiqueta de um pedido pago (ex.: compra recusada por falta de saldo no Melhor Envio).
 * A tarefa continua de onde parou: não coloca no carrinho nem paga de novo.
 */
export function createLabelRetry({
  isPaid,
  queue,
}: {
  isPaid: (saleOrderId: string) => Promise<boolean>;
  queue: Pick<JobQueue, 'enqueue' | 'retry'>;
}): RetryLabel {
  return async (saleOrderId) => {
    if (!(await isPaid(saleOrderId))) return { status: 'not_paid' };
    const outcome = await queue.retry(labelJobKey(saleOrderId));
    switch (outcome.status) {
      case 'requeued':
        return { status: 'requeued', lastError: outcome.lastError };
      case 'pending':
      case 'running':
        return { status: 'in_progress' };
      case 'done':
        return { status: 'already_done' };
      case 'missing': {
        const id = await queue.enqueue(CREATE_LABEL_JOB, { sale_order_id: saleOrderId, source: 'manual_retry' }, {
          dedupeKey: labelJobKey(saleOrderId),
          maxAttempts: 12,
        });
        // Outra requisição criou a tarefa entre as duas consultas.
        return id ? { status: 'queued' } : { status: 'in_progress' };
      }
    }
  };
}
