import type { FastifyReply, FastifyRequest } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    /** Usuário da sessão validada por requireSession (null antes da validação). */
    sessionUserId: string | null;
  }
}

export const bearerToken = (header: string | undefined) => /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];

export function requireClientId(clientId: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.client_id !== clientId) {
      return reply.code(403).send({ success: false, message: 'client_id inválido.' });
    }
  };
}

export function requireSession(sessions: { validate(token: string): Promise<string | null> }) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const token = bearerToken(request.headers.authorization);
    const userId = token ? await sessions.validate(token) : null;
    if (!userId) {
      return reply.code(401).send({ success: false, message: 'Sessão expirada. Faça login novamente.' });
    }
    request.sessionUserId = userId;
  };
}
