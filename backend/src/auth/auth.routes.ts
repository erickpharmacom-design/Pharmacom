import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { clientIpForDb } from '../client-ip.js';
import type { AuthRepository, ClientInfo } from './auth.repository.js';

export interface AuthRoutesOptions {
  repo: AuthRepository;
  clientId: string;
}

const LOGIN_FAILED = 'Login inválido.';

// Motivos que o usuário pode ver; qualquer outro vira LOGIN_FAILED
// (não revelar se o e-mail existe).
const LOGIN_REASON_MESSAGES = new Map([
  ['too many attempts, try later', 'Muitas tentativas. Tente novamente em 15 minutos.'],
  ['user is inactive', 'Usuário inativo.'],
]);

const RATE_LIMIT = { rateLimit: { max: 10, timeWindow: '1 minute' } };

const loginSchema = {
  body: {
    type: 'object',
    required: ['email', 'password'],
    properties: {
      email: { type: 'string', minLength: 1, maxLength: 254 },
      password: { type: 'string', minLength: 1, maxLength: 200 },
    },
  },
};

const clientInfo = (request: FastifyRequest): ClientInfo => ({
  ip: clientIpForDb(request),
  userAgent: request.headers['user-agent'] ?? null,
});

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, { repo, clientId }) => {
  app.addHook('onRequest', async (request, reply) => {
    if (request.headers.client_id !== clientId) {
      return reply.code(403).send({ success: false, message: 'client_id inválido.' });
    }
  });

  app.post<{ Body: { email: string; password: string } }>(
    '/login',
    { schema: loginSchema, attachValidation: true, config: RATE_LIMIT },
    async (request, reply) => {
      if (request.validationError || !request.body) {
        return reply.code(401).send({ success: false, message: LOGIN_FAILED });
      }

      const outcome = await repo.login(request.body.email, request.body.password, clientInfo(request));
      if (!outcome.ok) {
        const message = LOGIN_REASON_MESSAGES.get(outcome.reason) ?? LOGIN_FAILED;
        return reply.code(401).send({ success: false, message });
      }

      return {
        success: true,
        message: outcome.message,
        payload: [{ success: true, message: outcome.message, ...outcome.session }],
      };
    },
  );
};
