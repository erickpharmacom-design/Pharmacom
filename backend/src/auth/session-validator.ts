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
  // Logout que acontece enquanto uma validação ainda espera o banco não pode
  // deixar aquela validação gravar o token como válido depois.
  const forgottenAt = new Map<string, number>();

  return {
    async validate(accessToken) {
      const key = hashToken(accessToken);
      const until = validUntil.get(key);
      if (until !== undefined && until > now()) return true;
      validUntil.delete(key);

      const startedAt = now();
      const session = await repo.validate(accessToken);
      if (!session) return false;
      if ((forgottenAt.get(key) ?? -Infinity) >= startedAt) return true;

      validUntil.set(key, Math.min(now() + ttlMs, Date.parse(session.expiresAt)));
      if (validUntil.size > maxEntries) {
        validUntil.delete(validUntil.keys().next().value as string);
      }
      return true;
    },

    forget(accessToken) {
      const key = hashToken(accessToken);
      validUntil.delete(key);
      forgottenAt.set(key, now());
      for (const [forgottenKey, at] of forgottenAt) {
        if (at < now() - ttlMs) forgottenAt.delete(forgottenKey);
      }
    },
  };
}
