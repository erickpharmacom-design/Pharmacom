import type { FastifyReply, FastifyRequest } from 'fastify';

export const bearerToken = (header: string | undefined) => /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];

export function requireClientId(clientId: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.client_id !== clientId) {
      return reply.code(403).send({ success: false, message: 'client_id inválido.' });
    }
  };
}

export function requireSession(sessions: { validate(token: string): Promise<boolean> }) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const token = bearerToken(request.headers.authorization);
    if (!token || !(await sessions.validate(token))) {
      return reply.code(401).send({ success: false, message: 'Sessão expirada. Faça login novamente.' });
    }
  };
}
