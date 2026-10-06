# Backend próprio de login — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Servir login, logout e refresh por um servidor Fastify próprio em `backend/`, com o mesmo contrato da Hyperflow, e fazer o front usá-lo quando `VITE_AUTH_API_URL` estiver definida.

**Architecture:** `buildApp({ config, repo })` monta um Fastify com CORS, rate-limit e as rotas `/website/users/*`; as rotas só conhecem a interface `AuthRepository`, cuja implementação real chama as funções existentes `sessions_hub.login_user / refresh_session / logout` via `pg`. Testes usam `app.inject` com repositório falso. O front ganha `authWebsiteHost`, que cai para a Hyperflow quando a variável não existe.

**Tech Stack:** Node 22, TypeScript 5.9, Fastify 5, @fastify/cors 11, @fastify/rate-limit 11, pg 8, tsx 4, `node:test`. Deploy: Docker + Fly.io (`sea`).

**Spec:** `docs/superpowers/specs/2026-10-06-backend-auth-design.md`

## Global Constraints

- Nada é criado, alterado ou excluído no banco: só `select` nas funções existentes `sessions_hub.login_user`, `sessions_hub.refresh_session`, `sessions_hub.logout` e `select 1`.
- `DB_URL` nunca vai para git, `fly.toml`, imagem Docker, variável `VITE_` ou log. Local: `backend/.env` (já ignorado). Produção: `fly secrets`.
- Caminhos: `POST /website/users/login`, `POST /website/users/refresh-token`, `POST /website/users/logout`, `GET /health`.
- Header `client_id` obrigatório nas rotas `/website/users/*` → senão `403 { success: false, message: "client_id inválido." }`.
- Mensagens exatas: `Login inválido.` · `Muitas tentativas. Tente novamente em 15 minutos.` · `Usuário inativo.` · `Requisição recusada.` · `Logout realizado com sucesso.` · `Muitas tentativas. Aguarde um minuto e tente novamente.` · `Requisição inválida.` · `Erro interno. Tente novamente.` · refresh ok: `token refreshed`.
- Limites: e-mail ≤ 254, senha ≤ 200, refresh_token ≤ 512, body ≤ 10 KB, rate-limit 10 req/min por IP em login e refresh.
- IP do cliente = header `Fly-Client-IP`, senão IP do socket; nunca `X-Forwarded-For`/`trustProxy`. Ao banco vai `null` se não for IP válido.
- Pool `pg`: `max: 5`, `statement_timeout: 5000`, `connectionTimeoutMillis: 5000`.
- Fly: app `pharmacom-hub-api`, `primary_region = "sea"`, porta 8080, `force_https = true`, health check `/health`.
- Nenhum comando `fly` é executado por agentes — deploy é do dono da conta.
- Shell dos comandos abaixo: Git Bash, a partir da raiz do repositório.
- Commits terminam com a linha `Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>`.

## Review Focus

1. Preflight CORS (`OPTIONS`) do navegador chega sem `client_id`; tem de responder 204 com `client_id` em `access-control-allow-headers`, senão o login no navegador quebra → teste na Task 4.
2. Cliente forjando `X-Forwarded-For` não pode escapar do rate-limit → teste na Task 4.
3. `Fly-Client-IP` com valor que não é IP não pode virar erro 500 no cast `::inet` → teste na Task 4 (repo recebe `ip: null`).
4. Banco fora do ar durante login devolve 500 genérico, sem vazar a mensagem do erro → teste na Task 4.
5. `VITE_AUTH_API_URL` com barra final ou só espaços → sem `//website` e com fallback para Hyperflow → teste na Task 8.

---

## File Structure

```
backend/
  package.json               scripts e dependências do servidor
  tsconfig.json              compila src/ → dist/ (NodeNext)
  .env.example               DB_URL, PROJECT_REF, CLIENT_ID, ALLOWED_ORIGINS, PORT (vazios)
  .dockerignore              impede .env, testes e SQL de entrarem na imagem
  Dockerfile                 build TS + runtime node:22-alpine não-root
  fly.toml                   configuração do app no Fly
  src/
    config.ts                lê/valida env → Config
    db.ts                    createPool(databaseUrl)
    client-ip.ts             clientIp(request), clientIpForDb(request)
    app.ts                   buildApp(): CORS, rate-limit, error handler, /health, registra authRoutes
    server.ts                entrypoint: config + pool + listen + shutdown
    auth/
      auth.repository.ts     AuthRepository + createPgAuthRepository(db)
      auth.routes.ts         authRoutes plugin (client_id, login, refresh-token, logout)
  tests/
    helpers.ts               makeRepo, makeApp, constantes
    config.test.ts
    auth.repository.test.ts
    app.test.ts
    login.test.ts
    refresh-logout.test.ts
    logging.test.ts
frontend/
  src/utils/authHost.ts      resolveAuthWebsiteHost()
  src/lib/api.ts             + authWebsiteHost; _doRefresh usa authWebsiteHost
  src/services/auth.service.ts  login/logout usam authWebsiteHost
  tests/authHost.test.mjs
  .env.example               + VITE_AUTH_API_URL=
README.md                    seção backend (dev, env, deploy Fly, rollback)
```

---

### Task 1: Scaffold do backend + configuração

**Files:**
- Create: `backend/package.json`, `backend/tsconfig.json`, `backend/src/config.ts`
- Modify: `backend/.env.example`
- Test: `backend/tests/config.test.ts`

**Interfaces:**
- Produces: `interface Config { port: number; databaseUrl: string; allowedOrigins: string[]; clientId: string }` e `loadConfig(env?: NodeJS.ProcessEnv): Config` em `src/config.ts`.

- [ ] **Step 1: Criar `backend/package.json`**

```json
{
  "name": "pharmacom-hub-api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": {
    "node": ">=22"
  },
  "scripts": {
    "dev": "tsx watch --env-file=.env src/server.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/server.js",
    "lint": "tsc --noEmit -p tsconfig.json",
    "test": "node --import tsx --test tests/*.test.ts"
  }
}
```

- [ ] **Step 2: Instalar dependências (gera `package-lock.json`)**

Run:
```bash
cd backend && npm install fastify@^5.12.5 @fastify/cors@^11.3.0 @fastify/rate-limit@^11.2.0 pg@^8.23.1 && npm install -D typescript@~5.9.3 tsx@^4.23.15 @types/node@^22.20.5 @types/pg@^8.23.1
```
Expected: `added N packages`, sem erros; `backend/package.json` ganha `dependencies` e `devDependencies`.

- [ ] **Step 3: Criar `backend/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src"]
}
```

- [ ] **Step 4: Escrever o teste que falha — `backend/tests/config.test.ts`**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';

const base = {
  DB_URL: 'postgresql://user:pass@host:5432/db',
  CLIENT_ID: 'abc',
  ALLOWED_ORIGINS: 'http://localhost:5173, https://app.example.com/',
};

test('lê e normaliza as variáveis', () => {
  assert.deepEqual(loadConfig(base), {
    port: 8080,
    databaseUrl: base.DB_URL,
    clientId: 'abc',
    allowedOrigins: ['http://localhost:5173', 'https://app.example.com'],
  });
});

test('usa PORT quando definida', () => {
  assert.equal(loadConfig({ ...base, PORT: '3000' }).port, 3000);
});

test('lista todas as variáveis ausentes sem vazar valores', () => {
  assert.throws(
    () => loadConfig({ DB_URL: 'postgresql://user:segredo@host/db' }),
    (error: Error) => {
      assert.match(error.message, /CLIENT_ID, ALLOWED_ORIGINS/);
      assert.doesNotMatch(error.message, /segredo/);
      return true;
    },
  );
});

test('trata variável só com espaços como ausente', () => {
  assert.throws(() => loadConfig({ ...base, CLIENT_ID: '   ' }), /CLIENT_ID/);
});

test('rejeita PORT inválida', () => {
  assert.throws(() => loadConfig({ ...base, PORT: 'abc' }), /PORT inválida/);
});
```

- [ ] **Step 5: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — `Cannot find module '.../src/config.js'`.

- [ ] **Step 6: Implementar `backend/src/config.ts`**

```ts
export interface Config {
  port: number;
  databaseUrl: string;
  allowedOrigins: string[];
  clientId: string;
}

const REQUIRED = ['DB_URL', 'CLIENT_ID', 'ALLOWED_ORIGINS'] as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing = REQUIRED.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }

  const port = Number(env.PORT ?? '8080');
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT inválida: ${env.PORT}`);
  }

  return {
    port,
    databaseUrl: env.DB_URL!.trim(),
    clientId: env.CLIENT_ID!.trim(),
    allowedOrigins: env
      .ALLOWED_ORIGINS!.split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  };
}
```

- [ ] **Step 7: Rodar e ver passar**

Run: `cd backend && npm test && npm run lint`
Expected: `# pass 5`, `# fail 0`; lint sem saída de erro.

- [ ] **Step 8: Atualizar `backend/.env.example`**

```
DB_URL=
PROJECT_REF=
# Mesmo valor de VITE_BACKEND_CLIENT_ID do front
CLIENT_ID=
# Origens do front separadas por vírgula
ALLOWED_ORIGINS=http://localhost:5173
PORT=8080
```

- [ ] **Step 9: Commit**

```bash
git add backend/package.json backend/package-lock.json backend/tsconfig.json backend/src/config.ts backend/tests/config.test.ts backend/.env.example
git commit -m "feat(backend): scaffold do servidor e leitura de configuração" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: Repositório de autenticação + pool do Postgres

**Files:**
- Create: `backend/src/auth/auth.repository.ts`, `backend/src/db.ts`
- Test: `backend/tests/auth.repository.test.ts`

**Interfaces:**
- Produces (em `src/auth/auth.repository.ts`):
  - `interface SessionTokens { session_id: string; user_id: string; access_token: string; refresh_token: string; expires_at: string }` (`expires_at` em ISO 8601)
  - `interface ClientInfo { ip: string | null; userAgent: string | null }`
  - `type LoginOutcome = { ok: true; message: string; session: SessionTokens } | { ok: false; reason: string }` (`reason` = mensagem crua do banco)
  - `interface AuthRepository { login(email: string, password: string, client: ClientInfo): Promise<LoginOutcome>; refresh(refreshToken: string, client: ClientInfo): Promise<SessionTokens | null>; logout(accessToken: string): Promise<boolean>; ping(): Promise<void> }`
  - `createPgAuthRepository(db: Pick<Pool, 'query'>): AuthRepository`
- Produces (em `src/db.ts`): `createPool(databaseUrl: string): pg.Pool`

- [ ] **Step 1: Escrever o teste que falha — `backend/tests/auth.repository.test.ts`**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgAuthRepository } from '../src/auth/auth.repository.js';

type Handler = (sql: string, params: unknown[]) => unknown[] | Error;

function fakeDb(handler: Handler) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      const result = handler(sql, params);
      if (result instanceof Error) throw result;
      return { rows: result };
    },
  };
}

const client = { ip: '203.0.113.7', userAgent: 'test-agent' };
const row = {
  session_id: 's-1',
  user_id: 'u-1',
  access_token: 'access-abc',
  refresh_token: 'refresh-def',
  expires_at: new Date('2026-10-06T20:00:00Z'),
};
const session = { ...row, expires_at: '2026-10-06T20:00:00.000Z' };
const pgError = (message: string, code: string) => Object.assign(new Error(message), { code });

test('login chama login_user com email, senha, ip e user-agent', async () => {
  const db = fakeDb(() => [{ success: true, message: 'login successful', ...row }]);
  const outcome = await createPgAuthRepository(db as never).login('A@B.com', 'senha', client);

  assert.equal(db.calls[0].sql, 'select * from sessions_hub.login_user($1, $2, $3::inet, $4)');
  assert.deepEqual(db.calls[0].params, ['A@B.com', 'senha', '203.0.113.7', 'test-agent']);
  assert.deepEqual(outcome, { ok: true, message: 'login successful', session });
});

test('login devolve o motivo da recusa do banco', async () => {
  const db = fakeDb(() => [
    { success: false, message: 'user is inactive', session_id: null, user_id: 'u-1', access_token: null, refresh_token: null, expires_at: null },
  ]);
  const outcome = await createPgAuthRepository(db as never).login('a@b.com', 'x', client);
  assert.deepEqual(outcome, { ok: false, reason: 'user is inactive' });
});

test('login sem linha de retorno vira credencial inválida', async () => {
  const db = fakeDb(() => []);
  const outcome = await createPgAuthRepository(db as never).login('a@b.com', 'x', client);
  assert.deepEqual(outcome, { ok: false, reason: 'invalid credentials' });
});

test('refresh chama refresh_session e devolve a sessão nova', async () => {
  const db = fakeDb(() => [row]);
  const result = await createPgAuthRepository(db as never).refresh('refresh-old', client);

  assert.equal(db.calls[0].sql, 'select * from sessions_hub.refresh_session($1, $2::inet, $3)');
  assert.deepEqual(db.calls[0].params, ['refresh-old', '203.0.113.7', 'test-agent']);
  assert.deepEqual(result, session);
});

test('refresh devolve null quando o banco recusa o token (P0001)', async () => {
  const db = fakeDb(() => pgError('invalid refresh token', 'P0001'));
  assert.equal(await createPgAuthRepository(db as never).refresh('x', client), null);
});

test('refresh propaga erros de infraestrutura', async () => {
  const db = fakeDb(() => pgError('connection terminated', '08006'));
  await assert.rejects(createPgAuthRepository(db as never).refresh('x', client), /connection terminated/);
});

test('logout devolve o boolean do banco', async () => {
  const revoked = fakeDb(() => [{ revoked: true }]);
  assert.equal(await createPgAuthRepository(revoked as never).logout('tok'), true);
  assert.equal(revoked.calls[0].sql, 'select sessions_hub.logout($1) as revoked');
  assert.deepEqual(revoked.calls[0].params, ['tok']);

  const notFound = fakeDb(() => [{ revoked: false }]);
  assert.equal(await createPgAuthRepository(notFound as never).logout('tok'), false);
});

test('ping executa select 1', async () => {
  const db = fakeDb(() => [{ '?column?': 1 }]);
  await createPgAuthRepository(db as never).ping();
  assert.equal(db.calls[0].sql, 'select 1');
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — `Cannot find module '.../src/auth/auth.repository.js'`.

- [ ] **Step 3: Implementar `backend/src/auth/auth.repository.ts`**

```ts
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
  ping(): Promise<void>;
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

    async ping() {
      await db.query('select 1');
    },
  };
}
```

- [ ] **Step 4: Implementar `backend/src/db.ts`**

```ts
import pg from 'pg';

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 5,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    // O certificado do Supabase não está na cadeia padrão do Node; a conexão segue criptografada.
    ssl: { rejectUnauthorized: false },
  });

  // Sem este listener, erro em conexão ociosa derruba o processo.
  pool.on('error', (error) => console.error('[pg] erro em conexão ociosa:', error.message));
  return pool;
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `cd backend && npm test && npm run lint`
Expected: `# pass 13`, `# fail 0`; lint limpo.

- [ ] **Step 6: Commit**

```bash
git add backend/src/auth/auth.repository.ts backend/src/db.ts backend/tests/auth.repository.test.ts
git commit -m "feat(backend): repositório de auth sobre as funções sessions_hub" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: Núcleo do app (CORS, rate-limit, erros, /health)

**Files:**
- Create: `backend/src/client-ip.ts`, `backend/src/app.ts`, `backend/tests/helpers.ts`
- Test: `backend/tests/app.test.ts`

**Interfaces:**
- Consumes: `AuthRepository`, `SessionTokens` (Task 2).
- Produces:
  - `src/client-ip.ts`: `clientIp(request: FastifyRequest): string`, `clientIpForDb(request: FastifyRequest): string | null`
  - `src/app.ts`: `interface AppConfig { allowedOrigins: string[]; clientId: string }`, `interface BuildAppOptions { config: AppConfig; repo: AuthRepository; log?: boolean | { stream: Writable } }`, `buildApp(options): Promise<FastifyInstance>`, `const TOO_MANY_REQUESTS: string`
  - `tests/helpers.ts`: `CLIENT_ID`, `ORIGIN`, `HEADERS`, `SESSION`, `makeRepo(overrides?)`, `makeApp(repo?, log?)`

- [ ] **Step 1: Criar `backend/tests/helpers.ts`**

```ts
import type { Writable } from 'node:stream';
import { buildApp } from '../src/app.js';
import type { AuthRepository, SessionTokens } from '../src/auth/auth.repository.js';

export const CLIENT_ID = 'test-client';
export const ORIGIN = 'http://localhost:5173';
export const HEADERS = { client_id: CLIENT_ID, 'content-type': 'application/json' };

export const SESSION: SessionTokens = {
  session_id: 'session-1',
  user_id: 'user-1',
  access_token: 'access-token-7f3a9c',
  refresh_token: 'refresh-token-b81e2d',
  expires_at: '2026-10-06T20:00:00.000Z',
};

export function makeRepo(overrides: Partial<AuthRepository> = {}): AuthRepository {
  return {
    login: async () => ({ ok: true, message: 'login successful', session: SESSION }),
    refresh: async () => SESSION,
    logout: async () => true,
    ping: async () => {},
    ...overrides,
  };
}

export function makeApp(repo: AuthRepository = makeRepo(), log?: { stream: Writable }) {
  return buildApp({ config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID }, repo, log });
}
```

- [ ] **Step 2: Escrever o teste que falha — `backend/tests/app.test.ts`**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeApp, makeRepo, ORIGIN } from './helpers.js';

test('GET /health responde ok quando o banco responde', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true });
  await app.close();
});

test('GET /health responde 503 quando o banco falha', async () => {
  const app = await makeApp(makeRepo({ ping: async () => { throw new Error('db down'); } }));
  const res = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.json(), { ok: false });
  await app.close();
});

test('CORS libera a origem permitida', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: ORIGIN } });
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  await app.close();
});

test('CORS não libera outra origem', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example' } });
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  await app.close();
});
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — `Cannot find module '.../src/app.js'`.

- [ ] **Step 4: Implementar `backend/src/client-ip.ts`**

```ts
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
```

- [ ] **Step 5: Implementar `backend/src/app.ts`**

```ts
import type { Writable } from 'node:stream';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AuthRepository } from './auth/auth.repository.js';
import { clientIp } from './client-ip.js';

export interface AppConfig {
  allowedOrigins: string[];
  clientId: string;
}

export interface BuildAppOptions {
  config: AppConfig;
  repo: AuthRepository;
  /** true = log em stdout; { stream } = log em outro destino (testes); omitido = sem log. */
  log?: boolean | { stream: Writable };
}

export const TOO_MANY_REQUESTS = 'Muitas tentativas. Aguarde um minuto e tente novamente.';
const INVALID_REQUEST = 'Requisição inválida.';
const INTERNAL_ERROR = 'Erro interno. Tente novamente.';

const REDACT_PATHS = [
  'req.headers.authorization',
  'password',
  '*.password',
  'access_token',
  '*.access_token',
  'refresh_token',
  '*.refresh_token',
];

export async function buildApp({ config, repo, log }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: log
      ? { level: 'info', redact: REDACT_PATHS, ...(typeof log === 'object' ? { stream: log.stream } : {}) }
      : false,
    bodyLimit: 10 * 1024,
  });

  await app.register(cors, {
    origin: config.allowedOrigins,
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Authorization', 'client_id'],
  });

  await app.register(rateLimit, {
    global: false,
    keyGenerator: clientIp,
    // statusCode é obrigatório: o objeto retornado é lançado como erro.
    errorResponseBuilder: () => ({ statusCode: 429, success: false, message: TOO_MANY_REQUESTS }),
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode === 429) {
      return reply.code(429).send({ success: false, message: TOO_MANY_REQUESTS });
    }
    if (statusCode < 500) {
      return reply.code(statusCode).send({ success: false, message: INVALID_REQUEST });
    }
    request.log.error({ err: error }, 'erro inesperado');
    return reply.code(500).send({ success: false, message: INTERNAL_ERROR });
  });

  app.get('/health', async (request, reply) => {
    try {
      await repo.ping();
      return { ok: true };
    } catch (error) {
      request.log.error({ err: error }, 'health check falhou');
      return reply.code(503).send({ ok: false });
    }
  });

  return app;
}
```

- [ ] **Step 6: Rodar e ver passar**

Run: `cd backend && npm test && npm run lint`
Expected: `# pass 17`, `# fail 0`; lint limpo.

- [ ] **Step 7: Commit**

```bash
git add backend/src/client-ip.ts backend/src/app.ts backend/tests/helpers.ts backend/tests/app.test.ts
git commit -m "feat(backend): app Fastify com CORS, rate-limit, tratamento de erros e /health" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: Rota de login (client_id, validação, mensagens, rate-limit)

**Files:**
- Create: `backend/src/auth/auth.routes.ts`
- Modify: `backend/src/app.ts` (registrar `authRoutes` antes do `return app`)
- Test: `backend/tests/login.test.ts`

**Interfaces:**
- Consumes: `AuthRepository`, `ClientInfo` (Task 2); `clientIpForDb` (Task 3); `makeApp`, `makeRepo`, `HEADERS`, `CLIENT_ID`, `ORIGIN`, `SESSION`, `TOO_MANY_REQUESTS` (Task 3).
- Produces: `interface AuthRoutesOptions { repo: AuthRepository; clientId: string }`, `authRoutes: FastifyPluginAsync<AuthRoutesOptions>` — registrado com `prefix: '/website/users'`. A Task 5 acrescenta rotas neste mesmo arquivo.

- [ ] **Step 1: Escrever o teste que falha — `backend/tests/login.test.ts`**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { TOO_MANY_REQUESTS } from '../src/app.js';
import type { ClientInfo, LoginOutcome } from '../src/auth/auth.repository.js';
import { CLIENT_ID, HEADERS, makeApp, makeRepo, ORIGIN, SESSION } from './helpers.js';

const LOGIN = '/website/users/login';
const CREDENTIALS = { email: 'ana@pharmacom.com', password: 'S3nh@-Teste' };

function recordingLogin(outcome: LoginOutcome = { ok: true, message: 'login successful', session: SESSION }) {
  const calls: Array<[string, string, ClientInfo]> = [];
  const repo = makeRepo({
    login: async (email, password, client) => {
      calls.push([email, password, client]);
      return outcome;
    },
  });
  return { calls, repo };
}

test('login certo devolve o formato da Hyperflow', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: CREDENTIALS });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), {
    success: true,
    message: 'login successful',
    payload: [{ success: true, message: 'login successful', ...SESSION }],
  });
  await app.close();
});

test('repassa email, senha, Fly-Client-IP e user-agent ao banco', async () => {
  const { calls, repo } = recordingLogin();
  const app = await makeApp(repo);
  await app.inject({
    method: 'POST',
    url: LOGIN,
    headers: { ...HEADERS, 'fly-client-ip': '198.51.100.20', 'user-agent': 'Mozilla/5.0 Teste' },
    payload: CREDENTIALS,
  });
  assert.deepEqual(calls, [
    [CREDENTIALS.email, CREDENTIALS.password, { ip: '198.51.100.20', userAgent: 'Mozilla/5.0 Teste' }],
  ]);
  await app.close();
});

test('Fly-Client-IP inválido vai ao banco como null, sem erro', async () => {
  const { calls, repo } = recordingLogin();
  const app = await makeApp(repo);
  const res = await app.inject({
    method: 'POST',
    url: LOGIN,
    headers: { ...HEADERS, 'fly-client-ip': 'nao-e-ip' },
    payload: CREDENTIALS,
  });
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0][2].ip, null);
  await app.close();
});

const refusals: Array<[string, string]> = [
  ['invalid credentials', 'Login inválido.'],
  ['too many attempts, try later', 'Muitas tentativas. Tente novamente em 15 minutos.'],
  ['user is inactive', 'Usuário inativo.'],
  ['constructor', 'Login inválido.'],
];

for (const [reason, message] of refusals) {
  test(`recusa "${reason}" vira 401 "${message}"`, async () => {
    const { repo } = recordingLogin({ ok: false, reason });
    const app = await makeApp(repo);
    const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: CREDENTIALS });
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.json(), { success: false, message });
    await app.close();
  });
}

const invalidBodies: Array<[string, Record<string, unknown> | undefined]> = [
  ['sem body', undefined],
  ['sem senha', { email: CREDENTIALS.email }],
  ['senha vazia', { email: CREDENTIALS.email, password: '' }],
  ['senha com mais de 200 caracteres', { email: CREDENTIALS.email, password: 'x'.repeat(201) }],
  ['email com mais de 254 caracteres', { email: `${'a'.repeat(250)}@b.com`, password: 'x' }],
];

for (const [label, payload] of invalidBodies) {
  test(`body inválido (${label}) vira 401 sem tocar no banco`, async () => {
    const { calls, repo } = recordingLogin();
    const app = await makeApp(repo);
    const res = await app.inject({
      method: 'POST',
      url: LOGIN,
      headers: payload ? HEADERS : { client_id: CLIENT_ID },
      payload,
    });
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.json(), { success: false, message: 'Login inválido.' });
    assert.equal(calls.length, 0);
    await app.close();
  });
}

test('JSON malformado vira 400 "Requisição inválida."', async () => {
  const app = await makeApp();
  const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: '{"email":' });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Requisição inválida.' });
  await app.close();
});

test('sem client_id ou com client_id errado responde 403 sem tocar no banco', async () => {
  const { calls, repo } = recordingLogin();
  const app = await makeApp(repo);
  for (const headers of [{ 'content-type': 'application/json' }, { ...HEADERS, client_id: 'outro' }]) {
    const res = await app.inject({ method: 'POST', url: LOGIN, headers, payload: CREDENTIALS });
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.json(), { success: false, message: 'client_id inválido.' });
  }
  assert.equal(calls.length, 0);
  await app.close();
});

test('banco fora do ar vira 500 genérico sem vazar o erro', async () => {
  const app = await makeApp(makeRepo({ login: async () => { throw new Error('password authentication failed for user postgres'); } }));
  const res = await app.inject({ method: 'POST', url: LOGIN, headers: HEADERS, payload: CREDENTIALS });
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.json(), { success: false, message: 'Erro interno. Tente novamente.' });
  await app.close();
});

test('limita 10 tentativas por minuto por IP', async () => {
  const app = await makeApp();
  const attempt = (ip: string) =>
    app.inject({ method: 'POST', url: LOGIN, headers: { ...HEADERS, 'fly-client-ip': ip }, payload: CREDENTIALS });

  for (let i = 0; i < 10; i += 1) {
    assert.equal((await attempt('198.51.100.1')).statusCode, 200);
  }
  const blocked = await attempt('198.51.100.1');
  assert.equal(blocked.statusCode, 429);
  assert.deepEqual(blocked.json(), { success: false, message: TOO_MANY_REQUESTS });
  assert.equal((await attempt('198.51.100.2')).statusCode, 200);
  await app.close();
});

test('X-Forwarded-For forjado não escapa do limite', async () => {
  const app = await makeApp();
  const attempt = (i: number) =>
    app.inject({
      method: 'POST',
      url: LOGIN,
      headers: { ...HEADERS, 'x-forwarded-for': `10.0.0.${i}` },
      payload: CREDENTIALS,
    });

  for (let i = 0; i < 10; i += 1) {
    assert.equal((await attempt(i)).statusCode, 200);
  }
  assert.equal((await attempt(99)).statusCode, 429);
  await app.close();
});

test('preflight CORS do navegador passa sem client_id', async () => {
  const app = await makeApp();
  const res = await app.inject({
    method: 'OPTIONS',
    url: LOGIN,
    headers: {
      origin: ORIGIN,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,client_id',
    },
  });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  assert.match(String(res.headers['access-control-allow-headers']), /client_id/);
  await app.close();
});

test('POST da origem permitida recebe header CORS', async () => {
  const app = await makeApp();
  const res = await app.inject({
    method: 'POST',
    url: LOGIN,
    headers: { ...HEADERS, origin: ORIGIN },
    payload: CREDENTIALS,
  });
  assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
  await app.close();
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — testes de `login.test.ts` recebem 404 (rota não existe).

- [ ] **Step 3: Implementar `backend/src/auth/auth.routes.ts`**

```ts
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { clientIpForDb } from '../client-ip.js';
import type { AuthRepository, ClientInfo } from './auth.repository.js';

export interface AuthRoutesOptions {
  repo: AuthRepository;
  clientId: string;
}

const LOGIN_FAILED = 'Login inválido.';

// Motivos que o usuário pode ver; qualquer outro vira LOGIN_FAILED
// (não revelar se o e-mail existe).
const LOGIN_REASON_MESSAGES = new Map([
  ['too many attempts, try later', 'Muitas tentativas. Tente novamente em 15 minutos.'],
  ['user is inactive', 'Usuário inativo.'],
]);

const RATE_LIMIT = { rateLimit: { max: 10, timeWindow: '1 minute' } };

const loginSchema = {
  body: {
    type: 'object',
    required: ['email', 'password'],
    properties: {
      email: { type: 'string', minLength: 1, maxLength: 254 },
      password: { type: 'string', minLength: 1, maxLength: 200 },
    },
  },
};

const clientInfo = (request: FastifyRequest): ClientInfo => ({
  ip: clientIpForDb(request),
  userAgent: request.headers['user-agent'] ?? null,
});

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, { repo, clientId }) => {
  app.addHook('onRequest', async (request, reply) => {
    if (request.headers.client_id !== clientId) {
      return reply.code(403).send({ success: false, message: 'client_id inválido.' });
    }
  });

  app.post<{ Body: { email: string; password: string } }>(
    '/login',
    { schema: loginSchema, attachValidation: true, config: RATE_LIMIT },
    async (request, reply) => {
      if (request.validationError || !request.body) {
        return reply.code(401).send({ success: false, message: LOGIN_FAILED });
      }

      const outcome = await repo.login(request.body.email, request.body.password, clientInfo(request));
      if (!outcome.ok) {
        const message = LOGIN_REASON_MESSAGES.get(outcome.reason) ?? LOGIN_FAILED;
        return reply.code(401).send({ success: false, message });
      }

      return {
        success: true,
        message: outcome.message,
        payload: [{ success: true, message: outcome.message, ...outcome.session }],
      };
    },
  );
};
```

- [ ] **Step 4: Registrar as rotas em `backend/src/app.ts`**

Adicionar o import no topo:
```ts
import { authRoutes } from './auth/auth.routes.js';
```
E, logo antes de `return app;`:
```ts
  await app.register(authRoutes, { prefix: '/website/users', repo, clientId: config.clientId });
```

- [ ] **Step 5: Rodar e ver passar**

Run: `cd backend && npm test && npm run lint`
Expected: `# fail 0` (17 anteriores + 19 de login = `# pass 36`); lint limpo.

- [ ] **Step 6: Commit**

```bash
git add backend/src/auth/auth.routes.ts backend/src/app.ts backend/tests/login.test.ts
git commit -m "feat(backend): rota de login compatível com a Hyperflow" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: Rotas de refresh-token e logout

**Files:**
- Modify: `backend/src/auth/auth.routes.ts`
- Test: `backend/tests/refresh-logout.test.ts`

**Interfaces:**
- Consumes: `authRoutes`, `RATE_LIMIT`, `LOGIN_FAILED`, `clientInfo` (Task 4, mesmo arquivo); helpers da Task 3.
- Produces: `POST /website/users/refresh-token`, `POST /website/users/logout`.

- [ ] **Step 1: Escrever o teste que falha — `backend/tests/refresh-logout.test.ts`**

```ts
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClientInfo } from '../src/auth/auth.repository.js';
import { CLIENT_ID, HEADERS, makeApp, makeRepo, SESSION } from './helpers.js';

const REFRESH = '/website/users/refresh-token';
const LOGOUT = '/website/users/logout';

test('refresh certo devolve a sessão nova no formato da Hyperflow', async () => {
  const calls: Array<[string, ClientInfo]> = [];
  const app = await makeApp(makeRepo({ refresh: async (token, client) => { calls.push([token, client]); return SESSION; } }));
  const res = await app.inject({
    method: 'POST',
    url: REFRESH,
    headers: { ...HEADERS, 'fly-client-ip': '198.51.100.30', 'user-agent': 'UA' },
    payload: { refresh_token: 'refresh-old' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'token refreshed', payload: [SESSION] });
  assert.deepEqual(calls, [['refresh-old', { ip: '198.51.100.30', userAgent: 'UA' }]]);
  await app.close();
});

test('refresh com token recusado vira 401 "Login inválido."', async () => {
  const app = await makeApp(makeRepo({ refresh: async () => null }));
  const res = await app.inject({ method: 'POST', url: REFRESH, headers: HEADERS, payload: { refresh_token: 'x' } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Login inválido.' });
  await app.close();
});

test('refresh sem token vira 401 sem tocar no banco', async () => {
  let called = false;
  const app = await makeApp(makeRepo({ refresh: async () => { called = true; return SESSION; } }));
  const res = await app.inject({ method: 'POST', url: REFRESH, headers: HEADERS, payload: {} });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Login inválido.' });
  assert.equal(called, false);
  await app.close();
});

test('refresh também tem limite de 10 por minuto por IP', async () => {
  const app = await makeApp();
  const attempt = () => app.inject({ method: 'POST', url: REFRESH, headers: HEADERS, payload: { refresh_token: 'x' } });
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await attempt()).statusCode, 200);
  }
  assert.equal((await attempt()).statusCode, 429);
  await app.close();
});

function recordingLogout(result = true) {
  const tokens: string[] = [];
  const repo = makeRepo({ logout: async (token) => { tokens.push(token); return result; } });
  return { tokens, repo };
}

test('logout usa o token do header Authorization', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({
    method: 'POST',
    url: LOGOUT,
    headers: { ...HEADERS, authorization: 'Bearer tok-header' },
    payload: { access_token: 'tok-body' },
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { success: true, message: 'Logout realizado com sucesso.' });
  assert.deepEqual(tokens, ['tok-header']);
  await app.close();
});

test('logout usa access_token do body quando não há header', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: HEADERS, payload: { access_token: 'tok-body' } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(tokens, ['tok-body']);
  await app.close();
});

test('logout de sessão inexistente vira 401 "Requisição recusada."', async () => {
  const { repo } = recordingLogout(false);
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: { ...HEADERS, authorization: 'Bearer x' } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Requisição recusada.' });
  await app.close();
});

test('logout sem token vira 401 sem tocar no banco', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: { client_id: CLIENT_ID } });
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.json(), { success: false, message: 'Requisição recusada.' });
  assert.deepEqual(tokens, []);
  await app.close();
});

test('logout exige client_id', async () => {
  const { tokens, repo } = recordingLogout();
  const app = await makeApp(repo);
  const res = await app.inject({ method: 'POST', url: LOGOUT, headers: { authorization: 'Bearer x' } });
  assert.equal(res.statusCode, 403);
  assert.deepEqual(tokens, []);
  await app.close();
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd backend && npm test`
Expected: FAIL — testes de `refresh-logout.test.ts` recebem 404.

- [ ] **Step 3: Implementar as rotas em `backend/src/auth/auth.routes.ts`**

Abaixo de `const LOGIN_FAILED = 'Login inválido.';` adicionar:
```ts
const LOGOUT_REFUSED = 'Requisição recusada.';
```

Abaixo de `loginSchema` adicionar:
```ts
const refreshSchema = {
  body: {
    type: 'object',
    required: ['refresh_token'],
    properties: {
      refresh_token: { type: 'string', minLength: 1, maxLength: 512 },
    },
  },
};

const bearerToken = (header: string | undefined) => /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
```

Dentro de `authRoutes`, depois da rota `/login`, adicionar:
```ts
  app.post<{ Body: { refresh_token: string } }>(
    '/refresh-token',
    { schema: refreshSchema, attachValidation: true, config: RATE_LIMIT },
    async (request, reply) => {
      if (request.validationError || !request.body) {
        return reply.code(401).send({ success: false, message: LOGIN_FAILED });
      }

      const session = await repo.refresh(request.body.refresh_token, clientInfo(request));
      if (!session) {
        return reply.code(401).send({ success: false, message: LOGIN_FAILED });
      }

      return { success: true, message: 'token refreshed', payload: [session] };
    },
  );

  app.post<{ Body: { access_token?: unknown } | undefined }>('/logout', async (request, reply) => {
    const bodyToken = typeof request.body?.access_token === 'string' ? request.body.access_token.trim() : '';
    const token = bearerToken(request.headers.authorization) ?? bodyToken;
    if (!token) {
      return reply.code(401).send({ success: false, message: LOGOUT_REFUSED });
    }

    const revoked = await repo.logout(token);
    if (!revoked) {
      return reply.code(401).send({ success: false, message: LOGOUT_REFUSED });
    }

    return { success: true, message: 'Logout realizado com sucesso.' };
  });
```

- [ ] **Step 4: Rodar e ver passar**

Run: `cd backend && npm test && npm run lint`
Expected: `# fail 0` (`# pass 45`); lint limpo.

- [ ] **Step 5: Commit**

```bash
git add backend/src/auth/auth.routes.ts backend/tests/refresh-logout.test.ts
git commit -m "feat(backend): rotas de refresh-token e logout" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 6: Logs sem segredos + entrypoint + smoke contra o banco real

**Files:**
- Create: `backend/src/server.ts`
- Modify: `backend/.env` (local, ignorado pelo git — só acrescentar linhas)
- Test: `backend/tests/logging.test.ts`

**Interfaces:**
- Consumes: `loadConfig` (Task 1), `createPool`, `createPgAuthRepository` (Task 2), `buildApp` (Task 3).

- [ ] **Step 1: Escrever o teste — `backend/tests/logging.test.ts`**

```ts
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import test from 'node:test';
import { HEADERS, makeApp, makeRepo, SESSION } from './helpers.js';

function memoryStream() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return { stream, text: () => chunks.join('') };
}

test('logs não expõem senha nem tokens', async () => {
  const PASSWORD = 'Senha-Muito-Secreta-91';
  const OLD_REFRESH = 'refresh-antigo-55aa';
  const logs = memoryStream();
  const repo = makeRepo({ refresh: async () => { throw new Error('banco fora do ar'); } });
  const app = await makeApp(repo, { stream: logs.stream });

  await app.inject({ method: 'POST', url: '/website/users/login', headers: HEADERS, payload: { email: 'a@b.com', password: PASSWORD } });
  await app.inject({ method: 'POST', url: '/website/users/refresh-token', headers: HEADERS, payload: { refresh_token: OLD_REFRESH } });
  await app.inject({ method: 'POST', url: '/website/users/logout', headers: { ...HEADERS, authorization: `Bearer ${SESSION.access_token}` } });
  await app.close();

  const text = logs.text();
  assert.match(text, /erro inesperado/, 'o log precisa estar ativo para o teste valer');
  for (const secret of [PASSWORD, OLD_REFRESH, SESSION.access_token, SESSION.refresh_token]) {
    assert.ok(!text.includes(secret), `segredo apareceu no log: ${secret}`);
  }
});
```

- [ ] **Step 2: Rodar**

Run: `cd backend && npm test`
Expected: PASS (`# pass 46`). A configuração de log/redact já veio na Task 3; este teste trava o comportamento. Se falhar, corrigir `REDACT_PATHS` em `src/app.ts` antes de seguir.

- [ ] **Step 3: Implementar `backend/src/server.ts`**

```ts
import { buildApp } from './app.js';
import { createPgAuthRepository } from './auth/auth.repository.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = await buildApp({ config, repo: createPgAuthRepository(pool), log: true });

const shutdown = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: '0.0.0.0', port: config.port });
```

- [ ] **Step 4: Build e lint**

Run: `cd backend && npm run lint && npm run build && ls dist`
Expected: sem erros; `dist/` contém `server.js`, `app.js`, `config.js`, `db.js`, `client-ip.js`, `auth/`.

- [ ] **Step 5: Completar `backend/.env` local sem imprimir segredos**

Copia o client id do front (mesmo valor que a Hyperflow aceita) e acrescenta as variáveis que faltam:
```bash
cid=$(grep '^VITE_BACKEND_CLIENT_ID=' frontend/.env | cut -d= -f2- | tr -d '"\r')
printf 'CLIENT_ID="%s"\nALLOWED_ORIGINS="http://localhost:5173"\nPORT=8080\n' "$cid" >> backend/.env
grep -c . backend/.env
git check-ignore backend/.env
```
Expected: `5` linhas; `backend/.env` listado como ignorado.

- [ ] **Step 6: Contar eventos de auth antes do smoke (somente leitura)**

Run:
```bash
node --env-file=backend/.env -e "const pg=require('./backend/node_modules/pg');const c=new pg.Client({connectionString:process.env.DB_URL,ssl:{rejectUnauthorized:false}});c.connect().then(()=>c.query('select count(*)::int n from sessions_hub.auth_events')).then(r=>{console.log('auth_events',r.rows[0].n);return c.end()})"
```
Expected: `auth_events <N>`; anotar N.

- [ ] **Step 7: Subir o servidor local**

Run (em background): `cd backend && npm run dev`
Expected no log: `Server listening at http://0.0.0.0:8080`.

- [ ] **Step 8: Smoke**

Run:
```bash
cid=$(grep '^CLIENT_ID=' backend/.env | cut -d= -f2- | tr -d '"\r')
curl -s http://localhost:8080/health; echo
curl -s -X POST http://localhost:8080/website/users/login -H "client_id: $cid" -H 'content-type: application/json' -d '{"email":"nao-existe-smoke@invalid.local","password":"x"}'; echo
curl -s -X POST http://localhost:8080/website/users/refresh-token -H "client_id: $cid" -H 'content-type: application/json' -d '{"refresh_token":"invalido"}'; echo
curl -s -X POST http://localhost:8080/website/users/login -H 'content-type: application/json' -d '{"email":"a@b.com","password":"x"}'; echo
```
Expected, nesta ordem:
```
{"ok":true}
{"success":false,"message":"Login inválido."}
{"success":false,"message":"Login inválido."}
{"success":false,"message":"client_id inválido."}
```

- [ ] **Step 9: Confirmar que nada foi gravado**

Repetir o comando do Step 6.
Expected: `auth_events <N>` — mesmo número anotado. Depois parar o servidor do Step 7.

- [ ] **Step 10: Commit**

```bash
git add backend/src/server.ts backend/tests/logging.test.ts
git status --short   # backend/.env NÃO pode aparecer
git commit -m "feat(backend): entrypoint do servidor e teste de logs sem segredos" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 7: Docker e configuração do Fly

**Files:**
- Create: `backend/Dockerfile`, `backend/.dockerignore`, `backend/fly.toml`

**Interfaces:**
- Consumes: scripts `build`/`start` (Task 1), `dist/server.js` (Task 6).

- [ ] **Step 1: Criar `backend/.dockerignore`**

```
node_modules
dist
tests
sql
supabase
.env
.env.*
!.env.example
fly.toml
```

- [ ] **Step 2: Criar `backend/Dockerfile`**

```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
```

- [ ] **Step 3: Criar `backend/fly.toml`**

```toml
# Segredos (DB_URL, CLIENT_ID, ALLOWED_ORIGINS) vão por `fly secrets set`, nunca aqui.
app = "pharmacom-hub-api"
primary_region = "sea" # Supabase está na AWS us-west-2

[env]
  PORT = "8080"

[http_service]
  internal_port = 8080
  force_https = true
  # Máquina sempre ligada (~US$ 2,19/mês). Para pagar só pelo uso:
  # auto_stop_machines = "stop" e min_machines_running = 0 (primeiro login fica mais lento).
  auto_stop_machines = "off"
  auto_start_machines = true
  min_machines_running = 1

  [[http_service.checks]]
    grace_period = "10s"
    interval = "30s"
    method = "GET"
    path = "/health"
    timeout = "5s"

[[vm]]
  size = "shared-cpu-1x"
  memory = "256mb"
```

- [ ] **Step 4: Build da imagem (Docker Desktop precisa estar aberto)**

Run: `docker build -t pharmacom-hub-api:local backend`
Expected: `naming to docker.io/library/pharmacom-hub-api:local`, sem erros.

- [ ] **Step 5: Verificar que segredos não entraram na imagem e que roda como não-root**

Run:
```bash
docker run --rm --entrypoint sh pharmacom-hub-api:local -c 'ls -a /app; id'
```
Expected: lista com `dist node_modules package-lock.json package.json` e **sem** `.env`; `uid=1000(node)`.

- [ ] **Step 6: Verificar que o container sobe (banco falso, sem segredos)**

Run:
```bash
docker run --rm -d --name hub-api-test -p 8081:8080 -e DB_URL=postgresql://x:x@127.0.0.1:1/x -e CLIENT_ID=x -e ALLOWED_ORIGINS=http://localhost:5173 pharmacom-hub-api:local
until curl -s -o /dev/null http://localhost:8081/health; do :; done; curl -s http://localhost:8081/health; echo
docker rm -f hub-api-test
```
Expected: `{"ok":false}` (servidor no ar, banco falso inacessível → 503).

- [ ] **Step 7: Commit**

```bash
git add backend/Dockerfile backend/.dockerignore backend/fly.toml
git commit -m "chore(backend): Dockerfile e configuração do Fly" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 8: Front usa o novo backend quando configurado

**Files:**
- Create: `frontend/src/utils/authHost.ts`, `frontend/tests/authHost.test.mjs`
- Modify: `frontend/src/lib/api.ts`, `frontend/src/services/auth.service.ts`, `frontend/.env.example`

**Interfaces:**
- Produces: `resolveAuthWebsiteHost(authApiUrl: string | undefined, fallbackWebsiteHost: string): string` e `authWebsiteHost: string` (exportado de `@/lib/api`).

- [ ] **Step 1: Escrever o teste que falha — `frontend/tests/authHost.test.mjs`**

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const sourceFile = path.resolve('src/utils/authHost.ts');
const sourceCode = await fs.readFile(sourceFile, 'utf8');
const transpiled = ts.transpileModule(sourceCode, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022
  },
  fileName: sourceFile
});

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'auth-host-test-'));
const tempModulePath = path.join(tempDir, 'authHost.mjs');
await fs.writeFile(tempModulePath, transpiled.outputText, 'utf8');

const { resolveAuthWebsiteHost } = await import(pathToFileURL(tempModulePath).href);

const HYPERFLOW = 'https://hyperflow.example/website';

test('usa o backend próprio quando VITE_AUTH_API_URL existe', () => {
  assert.equal(
    resolveAuthWebsiteHost('https://pharmacom-hub-api.fly.dev', HYPERFLOW),
    'https://pharmacom-hub-api.fly.dev/website'
  );
});

test('remove barras finais da URL', () => {
  assert.equal(resolveAuthWebsiteHost('http://localhost:8080//', HYPERFLOW), 'http://localhost:8080/website');
});

test('cai para a Hyperflow quando a variável está ausente ou vazia', () => {
  assert.equal(resolveAuthWebsiteHost(undefined, HYPERFLOW), HYPERFLOW);
  assert.equal(resolveAuthWebsiteHost('', HYPERFLOW), HYPERFLOW);
  assert.equal(resolveAuthWebsiteHost('   ', HYPERFLOW), HYPERFLOW);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `cd frontend && npm test`
Expected: FAIL — `ENOENT ... src/utils/authHost.ts`.

- [ ] **Step 3: Implementar `frontend/src/utils/authHost.ts`**

```ts
// Login, logout e refresh vão para o backend próprio quando VITE_AUTH_API_URL existe;
// sem ela continuam na Hyperflow (rollback = remover a variável).
export const resolveAuthWebsiteHost = (
  authApiUrl: string | undefined,
  fallbackWebsiteHost: string
): string => {
  const base = authApiUrl?.trim().replace(/\/+$/, '');
  return base ? `${base}/website` : fallbackWebsiteHost;
};
```

- [ ] **Step 4: Usar em `frontend/src/lib/api.ts`**

No topo do arquivo:
```ts
import { resolveAuthWebsiteHost } from '@/utils/authHost';
```
Logo depois do bloco `export const websiteBackendHost = ...;`:
```ts
export const authWebsiteHost = resolveAuthWebsiteHost(
  getEnv('VITE_AUTH_API_URL'),
  websiteBackendHost
);
```
Em `_doRefresh`, trocar
```ts
  if (!refreshToken || !websiteBackendHost || !backendClientId) return null;
```
por
```ts
  if (!refreshToken || !authWebsiteHost || !backendClientId) return null;
```
e trocar
```ts
    const res = await fetch(`${websiteBackendHost}/users/refresh-token`, {
```
por
```ts
    const res = await fetch(`${authWebsiteHost}/users/refresh-token`, {
```

- [ ] **Step 5: Usar em `frontend/src/services/auth.service.ts`**

Trocar o import
```ts
import { backendClientId, websiteBackendHost } from '@/lib/api';
```
por
```ts
import { authWebsiteHost, backendClientId } from '@/lib/api';
```
Nas duas funções (`login` e `logout`), trocar `!websiteBackendHost` por `!authWebsiteHost` na checagem de configuração, e trocar `${websiteBackendHost}/users/login` e `${websiteBackendHost}/users/logout` por `${authWebsiteHost}/users/login` e `${authWebsiteHost}/users/logout`. Conferir que não sobrou nenhum uso:

Run: `grep -n websiteBackendHost frontend/src/services/auth.service.ts`
Expected: nenhuma linha.

- [ ] **Step 6: Atualizar `frontend/.env.example`**

Acrescentar ao final:
```
# Backend próprio de login (vazio = continua usando a Hyperflow)
VITE_AUTH_API_URL=
```

- [ ] **Step 7: Rodar testes e build**

Run: `cd frontend && npm test && npm run build`
Expected: `# pass 43`, `# fail 0`; `✓ built in ...`.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/utils/authHost.ts frontend/tests/authHost.test.mjs frontend/src/lib/api.ts frontend/src/services/auth.service.ts frontend/.env.example
git commit -m "feat(frontend): login/logout/refresh usam VITE_AUTH_API_URL quando definida" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```

---

### Task 9: Documentação e verificação final

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Substituir a seção `## Backend` do `README.md`**

````markdown
## Backend

API Node (Fastify) que substitui as rotas de login da Hyperflow, chamando as
funções já existentes `sessions_hub.*` no Supabase.

```bash
cd backend
cp .env.example .env   # DB_URL, CLIENT_ID (= VITE_BACKEND_CLIENT_ID do front), ALLOWED_ORIGINS
npm install
npm run dev            # http://localhost:8080
npm test
npm run build
```

Rotas: `POST /website/users/login`, `POST /website/users/refresh-token`,
`POST /website/users/logout`, `GET /health`.

- `supabase/migrations/` — migrations do Supabase CLI
- `sql/` — funções RPC aplicadas manualmente

### Testar com o front local

Em `frontend/.env`: `VITE_AUTH_API_URL=http://localhost:8080`, depois `npm run dev`
nas duas pastas.

### Deploy no Fly (feito pelo dono da conta)

```bash
cd backend
fly launch --no-deploy --copy-config      # só na primeira vez
fly secrets set DB_URL="<URL do Session pooler do Supabase>" \
  CLIENT_ID="<mesmo VITE_BACKEND_CLIENT_ID>" \
  ALLOWED_ORIGINS="https://<domínio do front>"
fly deploy
curl https://pharmacom-hub-api.fly.dev/health   # {"ok":true}
```

Depois, na Vercel: `VITE_AUTH_API_URL=https://pharmacom-hub-api.fly.dev` e redeploy.
**Rollback:** remover `VITE_AUTH_API_URL` na Vercel e redeploy (volta para a Hyperflow).
````

- [ ] **Step 2: Verificação completa**

Run:
```bash
(cd backend && npm test && npm run lint && npm run build) && (cd frontend && npm test && npm run build)
git status --short
git log --oneline main..HEAD
```
Expected: backend `# pass 46` `# fail 0`; frontend `# pass 43` `# fail 0`; os dois builds ok; `git status` sem `.env` nem `dist/`; commits das Tasks 1–9 listados.

- [ ] **Step 3: Varredura de segredos no que vai para o git**

Run:
```bash
pw=$(grep '^DB_URL=' backend/.env | sed -E 's#.*://[^:]+:([^@]+)@.*#\1#')
git grep -c -F "$pw" $(git rev-list main..HEAD) -- . ; echo "exit=$?"
```
Expected: nenhuma linha de resultado e `exit=1` (senha não aparece em nenhum commit da branch).

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: como rodar, testar e publicar o backend de login" -m "Co-Authored-By: Claude Opus 5.5 (1M context) <noreply@anthropic.com>"
```
