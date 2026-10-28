import type { FastifyPluginAsync } from 'fastify';
import type { JobQueue } from '../jobs/job-queue.js';
import type { PaymentsRepository } from './payments.repository.js';
import { PROCESS_PAYMENT_JOB } from './process-payment.job.js';

export interface WebhooksRoutesOptions {
  repo: PaymentsRepository;
  queue: Pick<JobQueue, 'enqueue'>;
}

const webhookSchema = {
  body: {
    type: 'object',
    required: ['order_nsu', 'transaction_nsu', 'invoice_slug'],
    properties: {
      order_nsu: { type: 'string', minLength: 1, maxLength: 200 },
      transaction_nsu: { type: 'string', minLength: 1, maxLength: 200 },
      invoice_slug: { type: 'string', minLength: 1, maxLength: 200 },
    },
  },
};

// A InfinitePay espera resposta rápida e reenvia se receber 400 ou demorar.
// Aqui só grava e enfileira; o processamento (confirmação, estoque, etiqueta, mensagem) roda na fila.
export const webhooksRoutes: FastifyPluginAsync<WebhooksRoutesOptions> = async (app, { repo, queue }) => {
  app.post<{ Body: Record<string, unknown> & { order_nsu: string; transaction_nsu: string; invoice_slug: string } }>(
    '/infinitepay',
    {
      schema: webhookSchema,
      bodyLimit: 64 * 1024,
      config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const body = request.body;
      try {
        await repo.saveWebhookEvent('infinitepay', body.transaction_nsu, body);
        // Reenvio do mesmo pagamento: a chave impede segunda tarefa.
        await queue.enqueue(PROCESS_PAYMENT_JOB, body, {
          dedupeKey: `infinitepay:${body.transaction_nsu}`,
          maxAttempts: 12,
        });
      } catch (error) {
        request.log.error({ err: error, order_nsu: body.order_nsu }, 'falha ao registrar webhook da InfinitePay');
        // 400 faz a InfinitePay reenviar.
        return reply.code(400).send({ success: false });
      }
      return { success: true };
    },
  );
};
