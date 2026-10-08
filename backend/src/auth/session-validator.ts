import { createHash } from 'node:crypto';
import type { AuthRepository } from './auth.repository.js';

export interface SessionValidator {
  validate(accessToken: string): Promise<boolean>;
  forget(accessToken: string): void;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Evita uma ida ao banco por requisição só para checar o login.
// Guarda apenas sessões válidas (pelo TTL ou até a sessão expirar, o que vier antes);
// o logout chama forget() para o token revogado deixar de valer na hora.
export function createSessionValidator(
  repo: Pick<AuthRepository, 'validate'>,
  { ttlMs = 60_000, maxEntries = 1_000, now = Date.now } = {},
): SessionValidator {
  const validUntil = new Map<string, number>();

  return {
    async validate(accessToken) {
      const key = hashToken(accessToken);
      const until = validUntil.get(key);
      if (until !== undefined && until > now()) return true;
      validUntil.delete(key);

      const session = await repo.validate(accessToken);
      if (!session) return false;

      validUntil.set(key, Math.min(now() + ttlMs, Date.parse(session.expiresAt)));
      if (validUntil.size > maxEntries) {
        validUntil.delete(validUntil.keys().next().value as string);
      }
      return true;
    },

    forget(accessToken) {
      validUntil.delete(hashToken(accessToken));
    },
  };
}
