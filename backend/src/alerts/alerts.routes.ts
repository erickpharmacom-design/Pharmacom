import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { AlertReads } from './alert-reads.js';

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

  app.post<{ Body: { signatures: string[] } }>(
    '/alerts/mark_read',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['signatures'],
          properties: {
            signatures: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 200 } },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await reads.mark(request.sessionUserId!, request.body.signatures);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
