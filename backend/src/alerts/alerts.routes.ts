import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { AlertReadItem, AlertReads } from './alert-reads.js';

export interface AlertsRoutesOptions {
  clientId: string;
  sessions: SessionValidator;
  reads: AlertReads;
}

// Leitura dos pontos de atenção (sino), sempre do usuário da sessão.
export const alertsRoutes: FastifyPluginAsync<AlertsRoutesOptions> = async (app, { clientId, sessions, reads }) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  app.post('/alerts/get_reads', { config: READ_RATE_LIMIT }, async (request, reply) => {
    try {
      return { success: true, ...(await reads.list(request.sessionUserId!)) };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  const text = (max: number) => ({ type: ['string', 'null'], maxLength: max });

  // items: pontos limpos com o texto da hora (vai para o histórico).
  // signatures: formato antigo, só a assinatura (front publicado antes do histórico).
  app.post<{ Body: { items?: AlertReadItem[]; signatures?: string[] } }>(
    '/alerts/mark_read',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          anyOf: [{ required: ['items'] }, { required: ['signatures'] }],
          properties: {
            items: {
              type: 'array',
              minItems: 1,
              maxItems: 50,
              items: {
                type: 'object',
                required: ['signature'],
                properties: {
                  signature: { type: 'string', minLength: 1, maxLength: 200 },
                  label: text(200),
                  detail: text(500),
                  value: text(100),
                },
              },
            },
            signatures: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 200 } },
          },
        },
      },
    },
    async (request, reply) => {
      const items = request.body.items ?? (request.body.signatures ?? []).map((signature) => ({ signature }));
      try {
        await reads.mark(request.sessionUserId!, items);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
