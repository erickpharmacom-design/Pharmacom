import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

// Fly-Client-IP é definido pelo proxy do Fly. Fora do Fly vale o IP do socket.
// X-Forwarded-For não é usado: o cliente pode forjá-lo e escapar do rate-limit.
export function clientIp(request: FastifyRequest): string {
  const header = request.headers['fly-client-ip'];
  const flyIp = Array.isArray(header) ? header[0] : header;
  return flyIp?.trim() || request.ip;
}

// O banco faz cast para inet; valor inválido viraria erro 500.
export function clientIpForDb(request: FastifyRequest): string | null {
  const ip = clientIp(request);
  return isIP(ip) ? ip : null;
}
