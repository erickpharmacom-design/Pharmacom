# Dashboard API — Implementation Plan

> Execução: nativa (inline), TDD por tarefa, revisão final da branch.

**Goal:** as 6 rotas da tela Início no backend próprio, com cache/single-flight no servidor e TanStack Query no front.
**Spec:** `docs/superpowers/specs/2026-10-08-dashboard-api-design.md`
**Tech:** Fastify 5, pg 8, node:test + tsx · React 18, @tanstack/react-query 5.

## Global Constraints
- Só `select` em funções existentes; nada criado/alterado no banco.
- Rotas do dashboard exigem `client_id` (403) e Bearer válido (401 `Sessão expirada. Faça login novamente.`).
- TTLs: placar 60 s, vendedores 60 s, indicadores 300 s, atletas 300 s, vendas 15 s, pedidos com vendedor 15 s.
- `Cache-Control: no-cache` força nova consulta; front só envia com `VITE_DASHBOARD_API_URL` definida.
- Sem a variável, o front usa a Hyperflow como hoje.

## Review Focus
1. Duas requisições idênticas simultâneas → uma consulta ao banco (single-flight).
2. Token revogado no logout não continua valendo pelo cache do validador.
3. Erro do banco não fica cacheado (a próxima chamada tenta de novo).
4. numeric/bigint chegam ao front como número, não string.
5. Atualização local de pedido (etiqueta impressa) continua refletindo na tabela após migrar para React Query.

## Tasks
1. **Guards compartilhados** — `src/http/guards.ts` (`requireClientId`, `bearerToken`); auth.routes usa; testes atuais seguem verdes.
2. **TTL cache** — `src/cache/ttl-cache.ts` + `tests/ttl-cache.test.ts` (hit, expira, single-flight, erro não cacheado, fresh, limite de entradas).
3. **Validador de sessão** — `AuthRepository.validate()` (`sessions_hub.validate_session`, P0001 → null) + `src/auth/session-validator.ts` + testes (cache positivo, não cacheia negativo, respeita expires_at, forget); logout chama `forget`.
4. **Repositório do dashboard** — `src/dashboard/dashboard.repository.ts` + testes com db falso (SQL e parâmetros de cada função; `jsonb_agg`; vazios → `[]`).
5. **Rotas do dashboard** — `src/dashboard/dashboard.routes.ts`, registro em `app.ts`, CORS `Cache-Control` + `maxAge: 600`, `tests/dashboard.test.ts` (formato, 401/403, cache, no-cache, 400 em datas inválidas, rate-limit 120/min).
6. **Smoke real** — repositório real só leitura comparando com a tela; servidor local responde 401 sem token.
7. **Front: host + fresh** — `utils/websiteHost.ts` (renomeia authHost), `lib/freshRequests.ts`, `lib/api.ts` (`dashboardWebsiteHost`, `usesOwnDashboardApi`), services do dashboard; testes node.
8. **Front: React Query** — dependência, `lib/queryClient.ts`, provider em `main.tsx`, `dashboardQueries.ts`, migração dos 5 componentes, "Atualizar" global; build + testes.
9. **Docs + verificação final** — README, `.env.example`, suites, varredura de segredos, revisão final.
