import type { InfinitePayClient } from '../infinitepay/infinitepay.client.js';
import type { JobContext, JobHandler } from '../jobs/worker.js';
import { PermanentJobError } from '../jobs/worker.js';
import { CREATE_LABEL_JOB, labelJobKey } from '../shipping/create-label.job.js';
import type { PaymentsRepository } from './payments.repository.js';

export const PROCESS_PAYMENT_JOB = 'payment.infinitepay';

/** Valores aceitos por orders.abacatepay_payments.payment_type; o resto vira "checkout". */
const ALLOWED_METHODS = new Set(['pix', 'credit_card', 'apple_pay']);

/** O checkout monta o order_nsu como "sale-order-{id}-pix". */
export const saleOrderIdFromNsu = (orderNsu: unknown) => /sale-order-(\d+)/i.exec(String(orderNsu ?? ''))?.[1] ?? null;

const scheduleLabel = (enqueue: JobContext['enqueue'], saleOrderId: string, payment: Record<string, unknown>) =>
  // Uma etiqueta por pedido, mesmo que o pagamento chegue de novo.
  enqueue(CREATE_LABEL_JOB, { sale_order_id: saleOrderId, payment }, { dedupeKey: labelJobKey(saleOrderId), maxAttempts: 12 });

// Portado do fluxo "[ Webhook ] - Pagamentos". O webhook não tem assinatura, então:
// - o pagamento é confirmado direto com a InfinitePay (payment_check);
// - o valor confirmado precisa cobrir o total do pedido (a API de links aceita qualquer
//   valor com o nosso handle, então um link falso de R$ 1 seria "pago").
export function createProcessPaymentHandler({
  infinitePay,
  repo,
  now = () => new Date(),
  log,
}: {
  infinitePay: InfinitePayClient | null;
  repo: PaymentsRepository;
  now?: () => Date;
  log?: { warn(obj: object, msg: string): void };
}): JobHandler {
  return async (payload, { enqueue }) => {
    if (!infinitePay) throw new Error('INFINITEPAY_HANDLE não configurado');

    const webhook = payload as Record<string, unknown>;
    const orderNsu = String(webhook.order_nsu ?? '');
    const transactionNsu = String(webhook.transaction_nsu ?? '');
    const slug = String(webhook.invoice_slug ?? '');
    const saleOrderId = saleOrderIdFromNsu(orderNsu);
    if (!saleOrderId) throw new PermanentJobError(`order_nsu sem id do pedido: ${orderNsu}`);
    if (!transactionNsu || !slug) throw new PermanentJobError('Webhook sem transaction_nsu ou invoice_slug');

    const expected = await repo.findPayment(orderNsu);
    // O link é gravado antes de ser enviado ao cliente: sem ele, não há o que pagar.
    if (!expected) throw new PermanentJobError(`Nenhum pagamento criado para ${orderNsu}`);
    if (expected.saleOrderId !== saleOrderId) {
      throw new PermanentJobError(`Pagamento de ${orderNsu} pertence ao pedido ${expected.saleOrderId}, não ${saleOrderId}`);
    }

    const check = await infinitePay.paymentCheck({ orderNsu, transactionNsu, slug });
    // Ainda não consta como pago: tenta de novo mais tarde (a fila espaça as tentativas).
    if (!check.success || !check.paid) throw new Error(`InfinitePay não confirmou o pagamento ${transactionNsu}`);

    const expectedCents = Math.round(expected.totalAmount * 100);
    if (check.amount < expectedCents) {
      throw new PermanentJobError(
        `Valor pago (${check.amount} centavos) menor que o do pedido ${saleOrderId} (${expectedCents} centavos)`,
      );
    }

    const method = String(check.captureMethod ?? webhook.capture_method ?? '').trim().toLowerCase();
    const paymentMethod = ALLOWED_METHODS.has(method) ? method : 'checkout';
    const paymentInfo = {
      provider: 'infinitepay',
      order_nsu: orderNsu,
      transaction_nsu: transactionNsu,
      payment_method: paymentMethod,
      installments: check.installments,
      amount: check.amount / 100,
      paid_amount: check.paidAmount / 100,
      receipt_url: webhook.receipt_url ?? null,
    };

    // Mesmo formato e mesmo id de evento da Hyperflow: enquanto as duas recebem webhooks,
    // a função do banco reconhece o pagamento repetido e não baixa o estoque duas vezes.
    const processed = await repo.processPayment({
      id: `infinitepay-${transactionNsu}`,
      event: 'checkout.completed',
      devMode: false,
      provider: 'infinitepay',
      data: {
        id: orderNsu,
        externalId: orderNsu,
        status: 'PAID',
        amount: check.amount,
        paidAmount: check.paidAmount,
        metadata: {
          sale_order_id: Number(saleOrderId),
          payment_id: Number(expected.paymentId),
          external_id: orderNsu,
          provider: 'infinitepay',
          capture_method: check.captureMethod,
          payment_method: paymentMethod,
          installments: check.installments,
          invoice_slug: slug,
          transaction_nsu: transactionNsu,
          receipt_url: webhook.receipt_url ?? null,
          paid_at: now().toISOString(),
        },
      },
      infinitepay_webhook: webhook,
    });

    // Entrada no caixa da InfinitePay (idempotente). Informativa: não pode travar a etiqueta.
    const recordInflow = async () => {
      try {
        await repo.recordLinkInflow?.(expected.paymentId);
      } catch (error) {
        log?.warn({ err: error, saleOrderId }, 'falha ao lançar a entrada da venda no caixa');
      }
    };

    if (!processed || processed.success !== true) {
      throw new Error(`Banco recusou o pagamento ${transactionNsu}: ${JSON.stringify(processed)}`);
    }

    if (processed.duplicate === true) {
      if (processed.already_processed !== true) {
        // Evento gravado numa tentativa que falhou: a função atual não reprocessa (ver migration).
        throw new PermanentJobError(`Evento infinitepay-${transactionNsu} gravado sem processar; requer correção no banco`);
      }
      // Já pago (por esta fila ou pela Hyperflow). Garante a etiqueta: a tarefa confere se o
      // pedido já tem envio e a chave impede duas tarefas.
      await recordInflow();
      await scheduleLabel(enqueue, saleOrderId, paymentInfo);
      return { duplicate: true, sale_order_id: saleOrderId };
    }

    try {
      await repo.setPaymentMethod(expected.paymentId, paymentMethod);
    } catch (error) {
      // Informativo: não pode impedir a etiqueta de um pedido pago.
      log?.warn({ err: error, saleOrderId }, 'falha ao gravar a forma de pagamento');
    }

    await recordInflow();
    await scheduleLabel(enqueue, saleOrderId, paymentInfo);

    return {
      sale_order_id: saleOrderId,
      payment_id: expected.paymentId,
      stock_deducted: processed.stock_deducted === true,
      payment_method: paymentMethod,
    };
  };
}
