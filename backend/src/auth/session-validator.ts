import { createHash } from 'node:crypto';
import type { AuthRepository } from './auth.repository.js';

export interface SessionValidator {
  /** Id do usuário dono da sessão; null se o token for inválido ou expirado. */
  validate(accessToken: string): Promise<string | null>;
  /** Usuário da sessão se ela já está no cache; não vai ao banco. */
  peek(accessToken: string): string | null;
  forget(accessToken: string): void;
  /** Descarta do cache todas as sessões do usuário (ex.: usuário desativado). */
  forgetUser(userId: string): void;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

// Evita uma ida ao banco por requisição só para checar o login.
// Guarda apenas sessões válidas (pelo TTL ou até a sessão expirar, o que vier antes);
// o logout chama forget() para o token revogado deixar de valer na hora.
export function createSessionValidator(
  repo: Pick<AuthRepository, 'validate'>,
  { ttlMs = 60_000, maxEntries = 1_000, now = Date.now } = {},
): SessionValidator {
  const sessions = new Map<string, { userId: string; validUntil: number }>();
  // Logout que acontece enquanto uma validação ainda espera o banco não pode
  // deixar aquela validação gravar o token como válido depois.
  const forgottenAt = new Map<string, number>();

  return {
    async validate(accessToken) {
      const key = hashToken(accessToken);
      const cached = sessions.get(key);
      if (cached && cached.validUntil > now()) return cached.userId;
      sessions.delete(key);

      const startedAt = now();
      const session = await repo.validate(accessToken);
      if (!session) return null;
      if ((forgottenAt.get(key) ?? -Infinity) >= startedAt) return session.userId;

      sessions.set(key, {
        userId: session.userId,
        validUntil: Math.min(now() + ttlMs, Date.parse(session.expiresAt)),
      });
      if (sessions.size > maxEntries) {
        sessions.delete(sessions.keys().next().value as string);
      }
      return session.userId;
    },

    peek(accessToken) {
      const cached = sessions.get(hashToken(accessToken));
      return cached && cached.validUntil > now() ? cached.userId : null;
    },

    forget(accessToken) {
      const key = hashToken(accessToken);
      sessions.delete(key);
      forgottenAt.set(key, now());
      for (const [forgottenKey, at] of forgottenAt) {
        if (at < now() - ttlMs) forgottenAt.delete(forgottenKey);
      }
    },

    // O banco já recusa a sessão de usuário inativo; isto só evita o minuto de cache.
    forgetUser(userId) {
      for (const [key, cached] of sessions) {
        if (cached.userId === userId) sessions.delete(key);
      }
    },
  };
}
