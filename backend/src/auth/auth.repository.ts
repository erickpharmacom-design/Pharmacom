import type { Pool } from 'pg';

export interface SessionTokens {
  session_id: string;
  user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: string;
}

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

export type LoginOutcome =
  | { ok: true; message: string; session: SessionTokens }
  | { ok: false; reason: string };

export interface AuthRepository {
  login(email: string, password: string, client: ClientInfo): Promise<LoginOutcome>;
  refresh(refreshToken: string, client: ClientInfo): Promise<SessionTokens | null>;
  logout(accessToken: string): Promise<boolean>;
  validate(accessToken: string): Promise<ValidSession | null>;
  ping(): Promise<void>;
}

export interface ValidSession {
  userId: string;
  expiresAt: string;
}

interface SessionRow {
  session_id: string;
  user_id: string;
  access_token: string;
  refresh_token: string;
  expires_at: Date | string;
}

const toSession = (row: SessionRow): SessionTokens => ({
  session_id: row.session_id,
  user_id: row.user_id,
  access_token: row.access_token,
  refresh_token: row.refresh_token,
  expires_at: new Date(row.expires_at).toISOString(),
});

// RAISE EXCEPTION sem SQLSTATE explícito chega como P0001 (ex.: 'invalid refresh token').
const isRaisedException = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P0001';

// Só chama funções já existentes no schema sessions_hub; nenhuma escrita direta.
export function createPgAuthRepository(db: Pick<Pool, 'query'>): AuthRepository {
  return {
    async login(email, password, client) {
      const { rows } = await db.query(
        'select * from sessions_hub.login_user($1, $2, $3::inet, $4)',
        [email, password, client.ip, client.userAgent],
      );
      const row = rows[0];
      if (!row?.success) {
        return { ok: false, reason: row?.message ?? 'invalid credentials' };
      }
      return { ok: true, message: row.message, session: toSession(row) };
    },

    async refresh(refreshToken, client) {
      try {
        const { rows } = await db.query(
          'select * from sessions_hub.refresh_session($1, $2::inet, $3)',
          [refreshToken, client.ip, client.userAgent],
        );
        return rows[0] ? toSession(rows[0]) : null;
      } catch (error) {
        if (isRaisedException(error)) return null;
        throw error;
      }
    },

    async logout(accessToken) {
      const { rows } = await db.query('select sessions_hub.logout($1) as revoked', [accessToken]);
      return rows[0]?.revoked === true;
    },

    async validate(accessToken) {
      try {
        const { rows } = await db.query(
          'select user_id, expires_at from sessions_hub.validate_session($1)',
          [accessToken],
        );
        const row = rows[0];
        return row ? { userId: row.user_id, expiresAt: new Date(row.expires_at).toISOString() } : null;
      } catch (error) {
        if (isRaisedException(error)) return null;
        throw error;
      }
    },

    async ping() {
      await db.query('select 1');
    },
  };
}
