import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

// Fly-Client-IP é definido pelo proxy do Fly, então só vale rodando no Fly (trustFly);
// fora dele qualquer cliente poderia forjar o header e escapar do rate-limit.
// X-Forwarded-For não é usado pelo mesmo motivo.
export function clientIp(request: FastifyRequest, trustFly: boolean): string {
  if (!trustFly) return request.ip;
  const header = request.headers['fly-client-ip'];
  const flyIp = Array.isArray(header) ? header[0] : header;
  return flyIp?.trim() || request.ip;
}

// O banco faz cast para inet; valor inválido viraria erro 500.
export function clientIpForDb(request: FastifyRequest, trustFly: boolean): string | null {
  const ip = clientIp(request, trustFly);
  return isIP(ip) ? ip : null;
}
