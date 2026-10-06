import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { clientIpForDb } from '../client-ip.js';
import type { AuthRepository, ClientInfo } from './auth.repository.js';

export interface AuthRoutesOptions {
  repo: AuthRepository;
  clientId: string;
}

const LOGIN_FAILED = 'Login inválido.';
const LOGOUT_REFUSED = 'Requisição recusada.';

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

const refreshSchema = {
  body: {
    type: 'object',
    required: ['refresh_token'],
    properties: {
      refresh_token: { type: 'string', minLength: 1, maxLength: 512 },
    },
  },
};

const bearerToken = (header: string | undefined) => /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];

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

  app.post<{ Body: { refresh_token: string } }>(
    '/refresh-token',
    { schema: refreshSchema, attachValidation: true, config: RATE_LIMIT },
    async (request, reply) => {
      if (request.validationError || !request.body) {
        return reply.code(401).send({ success: false, message: LOGIN_FAILED });
      }

      const session = await repo.refresh(request.body.refresh_token, clientInfo(request));
      if (!session) {
        return reply.code(401).send({ success: false, message: LOGIN_FAILED });
      }

      return { success: true, message: 'token refreshed', payload: [session] };
    },
  );

  app.post<{ Body: { access_token?: unknown } | undefined }>('/logout', async (request, reply) => {
    const bodyToken = typeof request.body?.access_token === 'string' ? request.body.access_token.trim() : '';
    const token = bearerToken(request.headers.authorization) ?? bodyToken;
    if (!token) {
      return reply.code(401).send({ success: false, message: LOGOUT_REFUSED });
    }

    const revoked = await repo.logout(token);
    if (!revoked) {
      return reply.code(401).send({ success: false, message: LOGOUT_REFUSED });
    }

    return { success: true, message: 'Logout realizado com sucesso.' };
  });
};
