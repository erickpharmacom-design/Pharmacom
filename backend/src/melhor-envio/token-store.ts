import type { Pool } from 'pg';

const PROVIDER = 'melhor_envio';
const CACHE_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Renova quando faltar menos que isto para expirar. */
const RENEW_BEFORE_MS = 15 * DAY_MS;

export interface MelhorEnvioOAuthConfig {
  baseUrl: string;
  email: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
}

export interface TokenStore {
  /** Token atual: o do banco (renovado pelo backend) ou, sem ele, o do .env. */
  current(): Promise<string>;
  /** Renova se estiver perto de expirar. Devolve o que foi feito. */
  refreshIfNeeded(): Promise<'renewed' | 'still_valid' | 'not_configured'>;
}

/** Expiração gravada no próprio JWT (o token do Melhor Envio é um JWT). */
export function jwtExpiresAt(token: string): Date | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    return typeof payload.exp === 'number' ? new Date(payload.exp * 1000) : null;
  } catch {
    return null;
  }
}

export function createMelhorEnvioTokenStore({
  db,
  envToken,
  envRefreshToken,
  oauth,
  now = Date.now,
}: {
  db: Pick<Pool, 'query'>;
  envToken: string | null;
  envRefreshToken: string | null;
  /** Sem client id/secret não dá para renovar: o token do .env é usado até expirar. */
  oauth: MelhorEnvioOAuthConfig | null;
  now?: () => number;
}): TokenStore {
  let cached: { token: string; until: number } | null = null;

  const read = async () => {
    const { rows } = await db.query(
      'select access_token, refresh_token, expires_at from hub.integration_tokens where provider = $1',
      [PROVIDER],
    );
    return rows[0] as { access_token: string; refresh_token: string | null; expires_at: Date | null } | undefined;
  };

  const save = async (accessToken: string, refreshToken: string | null, expiresAt: Date | null) => {
    await db.query(
      `insert into hub.integration_tokens (provider, access_token, refresh_token, expires_at, updated_at)
       values ($1, $2, $3, $4, now())
       on conflict (provider) do update
         set access_token = excluded.access_token, refresh_token = excluded.refresh_token,
             expires_at = excluded.expires_at, updated_at = now()`,
      [PROVIDER, accessToken, refreshToken, expiresAt?.toISOString() ?? null],
    );
    cached = null;
  };

  return {
    async current() {
      if (cached && cached.until > now()) return cached.token;
      // Sem a tabela (banco antes da migration do hub) ou banco fora do ar: vale o token do .env.
      const row = await read().catch(() => undefined);
      const token = row?.access_token ?? envToken;
      if (!token) throw new Error('Token do Melhor Envio não configurado (MELHOR_ENVIO_TOKEN)');
      cached = { token, until: now() + CACHE_MS };
      return token;
    },

    async refreshIfNeeded() {
      let row = await read();
      // Primeira execução: o token do .env passa a ser guardado (e renovado) no banco.
      if (!row && envToken) {
        await save(envToken, envRefreshToken, jwtExpiresAt(envToken));
        row = await read();
      }
      if (!row || !oauth || !row.refresh_token) return 'not_configured';

      const expiresAt = row.expires_at ? new Date(row.expires_at).getTime() : 0;
      if (expiresAt - now() > RENEW_BEFORE_MS) return 'still_valid';

      const response = await (oauth.fetch ?? globalThis.fetch)(`${oauth.baseUrl.replace(/\/+$/, '')}/oauth/token`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': `Pharmacom (${oauth.email})`,
        },
        body: JSON.stringify({
          grant_type: 'refresh_token',
          refresh_token: row.refresh_token,
          client_id: oauth.clientId,
          client_secret: oauth.clientSecret,
        }),
        redirect: 'error',
      });
      const body = (await response.json().catch(() => null)) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      } | null;
      if (!response.ok || !body?.access_token) {
        throw new Error(`Falha ao renovar token do Melhor Envio (${response.status})`);
      }

      const expires = body.expires_in ? new Date(now() + body.expires_in * 1000) : jwtExpiresAt(body.access_token);
      await save(body.access_token, body.refresh_token ?? row.refresh_token, expires);
      return 'renewed';
    },
  };
}
