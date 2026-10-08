import type { FastifyReply, FastifyRequest } from 'fastify';

export const bearerToken = (header: string | undefined) => /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];

export function requireClientId(clientId: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.headers.client_id !== clientId) {
      return reply.code(403).send({ success: false, message: 'client_id inválido.' });
    }
  };
}
