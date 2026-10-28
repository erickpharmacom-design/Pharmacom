# Backend próprio para login (substitui rotas de auth da Hyperflow)

Data: 2026-10-06 · Status: aprovado em conversa, aguardando revisão do documento

## Objetivo

Tirar as rotas de autenticação (login, logout, refresh) da Hyperflow e servi-las
por um backend Node próprio em `backend/`, sem alterar nada no banco (nenhuma
tabela, função, permissão ou dado criado/editado/excluído fora do uso normal).
As demais rotas continuam na Hyperflow por enquanto e serão migradas depois.

**Sucesso:** usuários fazem login/logout e renovam a sessão pelo novo backend, as
demais telas (ainda na Hyperflow) continuam funcionando com o mesmo token, e é
possível voltar à Hyperflow só removendo uma variável de ambiente.

## Contexto (levantado no banco, somente leitura)

- Auth é próprio, no schema `sessions_hub` (não usa Supabase Auth):
  tabelas `users`, `sessions`, `auth_events`; funções `SECURITY DEFINER`.
- A Hyperflow apenas repassa para estas funções:

  | Rota Hyperflow                     | Função                                                        |
  |------------------------------------|---------------------------------------------------------------|
  | `POST /website/users/login`        | `sessions_hub.login_user(p_email, p_password, p_ip_address, p_user_agent)` → `success, message, session_id, user_id, access_token, refresh_token, expires_at` |
  | `POST /website/users/refresh-token`| `sessions_hub.refresh_session(p_refresh_token, p_ip_address, p_user_agent)` → `session_id, user_id, access_token, refresh_token, expires_at`; lança `invalid refresh token` |
  | `POST /website/users/logout`       | `sessions_hub.logout(p_access_token)` → `boolean`             |

- Tokens são opacos (32 bytes hex), o banco guarda só o SHA-256. Por isso tokens
  emitidos pelo novo backend são aceitos pelas rotas que continuam na Hyperflow.
- `login_user` já bloqueia o usuário por 15 min após 5 senhas erradas.
  Mensagens possíveis: `invalid credentials`, `user is inactive`,
  `too many attempts, try later`, `email and password are required`.
- O schema `sessions_hub` não é exposto pela API REST do Supabase; o acesso é
  feito por conexão Postgres direta (`DB_URL`).
- Supabase está na AWS `us-west-2`.

### Formato atual da Hyperflow (observado)

- Falha de login/refresh: `401 {"message":"Login inválido.","success":false}`
- Falha de logout: `401 {"message":"Requisição recusada.","success":false}`
- Sem header `client_id` válido: `403`
- Sucesso: o front aceita `payload` como objeto ou array (`payload[0]`).

## Decisões

| Tema       | Decisão                                                                 |
|------------|-------------------------------------------------------------------------|
| Hospedagem | Servidor Node próprio no Fly.io, região `sea` (perto de `us-west-2`)    |
| Framework  | Fastify + TypeScript                                                    |
| Contrato   | Mesmos caminhos e mesmo JSON da Hyperflow                               |
| Banco      | `pg` Pool contra o Session pooler do Supabase; usuário `postgres`       |

## Arquitetura

```
backend/
  src/
    server.ts              inicia o Fastify na porta PORT (padrão 8080)
    app.ts                 buildApp({ config, repo }) — CORS, rate-limit, rotas; testável via inject
    config.ts              lê/valida env (DB_URL, ALLOWED_ORIGINS, CLIENT_ID, PORT); falha no boot se faltar
    db.ts                  cria o Pool (max 5, statement_timeout 5s)
    auth/
      auth.routes.ts       rotas HTTP; traduz resultado do repo para o contrato Hyperflow
      auth.repository.ts   única camada que executa SQL (select * from sessions_hub.<fn>(...))
  tests/                   testes das rotas com repo falso
  Dockerfile  fly.toml  package.json  tsconfig.json  .env.example
```

`auth.routes.ts` depende só da interface do repositório, que é injetada em
`buildApp`; os testes passam um repositório falso, sem banco.

## Contrato HTTP

Todas as rotas `/website/users/*` exigem o header `client_id` igual a `CLIENT_ID`
(senão `403`, como hoje). Respostas em `application/json`.

### `POST /website/users/login`
Body: `{ email: string (≤254), password: string (≤200) }`

- Sucesso `200`:
  `{ success: true, message: "login successful", payload: [{ success, message, session_id, user_id, access_token, refresh_token, expires_at }] }`
- Falhas `401 { success: false, message }`:
  - `invalid credentials`, body inválido/ausente → `Login inválido.`
  - `too many attempts, try later` → `Muitas tentativas. Tente novamente em 15 minutos.`
  - `user is inactive` → `Usuário inativo.`

### `POST /website/users/refresh-token`
Body: `{ refresh_token: string }`

- Sucesso `200`: `{ success: true, message: "token refreshed", payload: [{ session_id, user_id, access_token, refresh_token, expires_at }] }`
- Token inválido/expirado/ausente → `401 { success: false, message: "Login inválido." }`

### `POST /website/users/logout`
Token: header `Authorization: Bearer <token>` ou body `{ access_token }`.

- `logout()` retorna `true` → `200 { success: true, message: "Logout realizado com sucesso." }`
- Retorna `false` ou token ausente → `401 { success: false, message: "Requisição recusada." }`

### `GET /health`
`select 1` no banco → `200 { ok: true }`; falha → `503 { ok: false }`.

### Erros gerais
- `client_id` ausente/errado → `403 { success: false, message: "client_id inválido." }`
- Rate-limit estourado → `429 { success: false, message: "Muitas tentativas. Aguarde um minuto e tente novamente." }`
- JSON malformado, body > 10 KB ou content-type não suportado → status 4xx do Fastify
  com `{ success: false, message: "Requisição inválida." }`
- Exceção de banco/rede → `500 { success: false, message: "Erro interno. Tente novamente." }`,
  detalhe só no log.

IP do cliente: header `Fly-Client-IP` (o proxy do Fly sobrescreve esse header),
senão o IP do socket. Não se usa `X-Forwarded-For`/`trustProxy`, que o cliente
pode forjar. O mesmo IP serve de chave do rate-limit e é enviado ao banco; se não
for um IP válido (`net.isIP`), envia `null`. User-agent do header `User-Agent`.

## Segurança

- `DB_URL` só em `fly secrets` (produção) e em `backend/.env` (local, já no
  `.gitignore`). Nunca em `fly.toml`, git ou variáveis `VITE_`.
- CORS restrito a `ALLOWED_ORIGINS` (domínio do front em produção + `http://localhost:5173`).
- Rate-limit em memória: 10 req/min por IP nas rotas de login e refresh (`429`).
- Body máximo de 10 KB; validação por JSON Schema do Fastify.
- Logger com `redact` para `req.headers.authorization`, `password`,
  `access_token`, `refresh_token`.
- HTTPS forçado pelo Fly (`force_https = true`).
- Container roda com usuário não-root.

## Front-end

- `frontend/src/lib/api.ts`: nova constante `authWebsiteHost` =
  `${VITE_AUTH_API_URL}/website` se definida, senão `websiteBackendHost`
  (Hyperflow). `_doRefresh` passa a usá-la.
- `frontend/src/services/auth.service.ts`: `login` e `logout` usam `authWebsiteHost`.
- `frontend/.env.example`: adiciona `VITE_AUTH_API_URL=`.
- Nenhuma mudança de UI, de `localStorage` ou das demais rotas.

## Deploy (Fly)

- `Dockerfile` multi-stage: build TS → `node:22-alpine` rodando `dist/server.js`.
- `fly.toml`: app `pharmacom-hub-api`, `primary_region = "sea"`,
  `internal_port = 8080`, health check em `/health`, `force_https = true`.
  Modo da máquina (sempre ligada ~US$ 2,19/mês ou auto-stop) é escolhido no deploy.
- Secrets: `DB_URL` (URL do Session pooler), `ALLOWED_ORIGINS`, `CLIENT_ID`.
- Deploy feito manualmente pelo dono da conta Fly. Nenhum custo antes disso.

## Testes

Backend (`node --test` + `tsx`, `app.inject`, repo falso):
- login ok → 200 no formato Hyperflow
- `invalid credentials` e e-mail inexistente → 401 `Login inválido.`
- bloqueado e inativo → 401 com a mensagem traduzida
- body inválido → 401 `Login inválido.`
- sem/errado `client_id` → 403
- 11ª requisição de login no minuto → 429
- refresh ok / inválido; logout ok / inválido / sem token
- origem fora de `ALLOWED_ORIGINS` não recebe header CORS
- erro do repo → 500 genérico
- senha e tokens não aparecem no log

Front: `npm run build` e os 40 testes atuais continuam passando.

Smoke real local: backend contra o banco real com e-mail inexistente
(não grava nada) → 401. Login com usuário real feito pelo dono.

## Rollout

1. Implementação na branch `feat/backend-auth` (base: `chore/split-frontend-backend`).
2. Teste local: backend + front com `VITE_AUTH_API_URL=http://localhost:8080`;
   login, navegar telas (Hyperflow), logout.
3. Deploy no Fly (`fly launch`, `fly secrets set`, `fly deploy`).
4. Pré-requisitos no front: `chore/split-frontend-backend` na main e Root Directory
   da Vercel = `frontend`. Então criar `VITE_AUTH_API_URL` na Vercel e redeploy.
5. Rollback: remover `VITE_AUTH_API_URL` na Vercel e redeploy.

## Fora do escopo

Demais rotas da Hyperflow; `create_user`; usuário de banco com permissões
mínimas; revogar `EXECUTE` de `PUBLIC` em `sessions_hub.*`; corrigir
`public.validate_session()` (sempre retorna válido); CI/CD.
