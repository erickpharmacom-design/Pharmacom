# Rotas da tela Início no backend próprio + menos chamadas repetidas

Data: 2026-10-08 · Status: aprovado em conversa · Base: `feat/backend-auth`

## Objetivo

Servir as 6 rotas da tela Início pelo backend Fastify em `backend/` (mesmo
contrato da Hyperflow) e reduzir chamadas repetidas ao banco e à rede.

**Sucesso:** a tela Início mostra os mesmos números com `VITE_DASHBOARD_API_URL`
apontando para o backend próprio; requisições idênticas simultâneas viram uma
só consulta no banco; atualização automática para quando a aba está escondida;
"Atualizar" atualiza a tela inteira; sem a variável, tudo volta para a Hyperflow.

## Restrições

- Nenhuma estrutura do banco é criada/alterada. Só `select` em funções existentes,
  todas verificadas como somente leitura (sem INSERT/UPDATE/DELETE no corpo).
- Todas as rotas exigem `client_id` (403) e `Authorization: Bearer` válido (401).

## Mapeamento (confirmado contra os números da tela em 2026-10-08)

| Rota (POST, prefixo `/website`) | Body | Função | Resposta |
|---|---|---|---|
| `/orders/get_scoreboard` | `{reference_date}` | `orders."1get_sales_scoreboard"(date)` | objeto jsonb |
| `/dashboard/get_crm_indicators` | `{start_date?, end_date?}` | `orders."1get_crm_indicators"(text, text)` | objeto jsonb |
| `/orders/get_sales` | `{start_date, end_date, search?}` | `orders.get_sales_dashboard(date, date, text)` | array (via `jsonb_agg`) |
| `/orders/get_orders_with_sellers` | `{start_date, end_date}` | `orders.get_orders_with_sellers(date, date)` | objeto jsonb `{orders, ...}` |
| `/reports/vendedores` | `{start_date, end_date}` | `orders.get_paid_sales_by_seller(text, text)` | objeto jsonb `{sellers, ...}` |
| `/contacts/get_athletes_performance` | `{}` | `contacts.get_athletes_performance()` | array (via `jsonb_agg`) |

Funções que retornam tabela são agregadas com `jsonb_agg` para que numeric/bigint
virem números JSON (o `pg` devolveria strings), igual ao que o front já recebe.

## Backend

- `http/guards.ts`: `requireClientId(clientId)` e `bearerToken()` compartilhados
  (auth passa a usá-los).
- `auth/session-validator.ts`: valida token com `sessions_hub.validate_session`
  (já existente); cache **só de positivos**, 60 s (ou até `expires_at`, o que vier
  antes), chave = SHA-256 do token, máx. 1000 entradas. Logout chama `forget(token)`.
- `cache/ttl-cache.ts`: cache em memória com TTL, **single-flight** (requisições
  iguais em andamento compartilham a mesma Promise), erros não são cacheados,
  máx. 500 entradas (remove a mais antiga). `fresh: true` ignora o valor guardado.
- `dashboard/dashboard.repository.ts` + `dashboard.routes.ts`.
- TTLs: placar 60 s · vendedores 60 s · indicadores 5 min · atletas 5 min ·
  vendas 15 s · pedidos com vendedor 15 s. Chave = rota + parâmetros.
- Header `Cache-Control: no-cache` na requisição → `fresh: true`.
- Rate-limit de leitura: 120 req/min por IP.
- Datas validadas `YYYY-MM-DD`; `search` ≤ 200; body inválido → 400 `Requisição inválida.`
- Sessão inválida → `401 { success: false, message: "Sessão expirada. Faça login novamente." }`.
- CORS: `Cache-Control` entra em `allowedHeaders`; `maxAge: 600` (preflight em cache 10 min).

## Front-end

- `utils/authHost.ts` → `utils/websiteHost.ts` (`resolveWebsiteHost`), usado por auth e dashboard.
- `lib/api.ts`: `dashboardWebsiteHost` e `usesOwnDashboardApi` a partir de `VITE_DASHBOARD_API_URL`.
- `lib/freshRequests.ts`: `requestFresh()` abre uma janela de 5 s em que as
  chamadas do dashboard mandam `Cache-Control: no-cache` — **só** se
  `usesOwnDashboardApi` (a Hyperflow pode recusar o header no preflight).
- Services do dashboard usam `dashboardWebsiteHost`; `getSellersReport` passa a
  enviar `Authorization` via `fetchWithAuth`.
- `@tanstack/react-query` v5: `QueryClientProvider` em `main.tsx`;
  `pages/dashboard/dashboardQueries.ts` com chaves `['dashboard', ...]` e hooks.
  Intervalos mantidos (pedidos 60 s, placar 120 s, indicadores 300 s) com
  `refetchIntervalInBackground: false`; `refetchOnWindowFocus` ligado; `staleTime` 30 s.
- Componentes (DashboardPage, SalesScoreboard, CrmIndicators, TopSellersCard,
  AthletePerformanceSection) trocam `useEffect`/`setInterval` por `useQuery`;
  mudanças locais de pedidos usam `queryClient.setQueryData`.
- "Atualizar" → `requestFresh()` + `refetchQueries({ queryKey: ['dashboard'] })`.

## Testes

Backend (repo falso): cada rota chama a função certa com os parâmetros certos e
devolve o formato esperado; 401 sem token/token inválido; 403 sem client_id;
cache serve a 2ª chamada; single-flight; `no-cache` força nova consulta; datas
inválidas → 400; validador cacheia positivos, não negativos, e esquece no logout.
Front: `resolveWebsiteHost`, `freshRequests`; build e testes existentes.
Smoke real só leitura: cada rota local com token inválido → 401; repositório real
contra o banco comparando contagens com a tela.

## Fora do escopo

Demais páginas/rotas da Hyperflow; mudanças visuais; correção de `refresh_session`.
