# Pharmacom HUB — Management

```
frontend/   App web (React + Vite + Tailwind), deploy na Vercel
backend/    API Node (login) + banco Supabase: migrations e SQL (RPCs), deploy no Fly
```

## Frontend

```bash
cd frontend
cp .env.example .env   # preencher
npm install
npm run dev            # http://localhost:5173
npm run build
npm test
```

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

Rotas (mesmo contrato da Hyperflow):

| Grupo | Rotas | Liga no front |
|---|---|---|
| Login | `POST /website/users/login`, `/refresh-token`, `/logout` | `VITE_AUTH_API_URL` |
| Tela Início | `POST /website/orders/get_scoreboard`, `/orders/get_sales`, `/orders/get_orders_with_sellers`, `/reports/vendedores`, `/dashboard/get_crm_indicators`, `/contacts/get_athletes_performance` | `VITE_DASHBOARD_API_URL` |
| Ações da tela Início | `POST /website/contacts/get_athlete_acquisition_sales`, `/contacts/get_client_sale_orders`, `/contacts/get_sale_partner_link_context`, `/contacts/link_sale_to_partner_manual` (grava), `/orders/toggle_label_printed` (grava), `/orders/get_label` (Melhor Envio: frente = etiqueta, verso = DACE; precisa de `MELHOR_ENVIO_TOKEN`) — sem cache; gravações limpam o cache relacionado | `VITE_DASHBOARD_API_URL` |
| Clientes / Fornecedores / Vendedores | `POST /website/clients/get_clients`, `/clients/create_client`, `/clients/create_or_update_client`, `/clients/deactivate_client`, `/clients/get-address-by-cep` (ViaCEP, cache 24 h), `/suppliers/get_suppliers`, `/suppliers/create_supplier`, `/suppliers/create_or_update_supplier`, `/suppliers/deactivate_supplier`, `/sellers/get_sellers`, `/clients/get-all-clients` (busca com endereço, tela de envio de catálogo) | `VITE_CONTACTS_API_URL` |
| Atletas / Parceiros | `POST /website/contacts/get_active_athletes`, `create_athlete`, `update_athlete`, `delete_athlete`, `create_partner_with_products`, `update_partner_with_products`, `get_athlete_leads`, `create_athlete_lead`, `update_athlete_lead`, `delete_athlete_lead`, `get_partner_financial_summary`, `get_partner_payment_accounts`, `get_partner_payment_history`, `get_partner_payment_products`, `create_partner_cash_payment`, `create_partner_product_payment` | `VITE_PARTNERS_API_URL` |
| Produtos / Catálogo | `POST /website/catalog/list_products`, `search_products`, `update_product`, `delete_product`, `update_minimum_stock_service_role`, `list_active_brands`, `deactivate_brand_service_role`, `get_product_groups`, `create_product_group`, `create_brand` (só criação; edição de marca continua na Hyperflow), `get-meta-products`, `create-product` (grava o formulário inteiro numa transação: `create_product` + `update_product1`), `/orders/register_manual_sale` (venda manual sem frete) — continuam na Hyperflow: `send_client_product` e `send_manual_catalog` (WhatsApp), `vendamanual_frete` (Melhor Envio) e a edição de marca | `VITE_CATALOG_API_URL` |
| Estoque | `POST /website/inventory/get_stock_movements` (período obrigatório, sem cache no servidor), `/inventory/create_stock_movement` (grava; responsável = usuário da sessão) | `VITE_INVENTORY_API_URL` |
| Saúde | `GET /health` | — |

As rotas da tela Início exigem `Authorization: Bearer` válido e têm cache em memória
(placar e vendedores 60 s, indicadores e atletas 5 min, pedidos 15 s), com
requisições iguais simultâneas compartilhando uma única consulta.
`Cache-Control: no-cache` (enviado pelo botão "Atualizar") força dados novos.

- `supabase/migrations/` — migrations do Supabase CLI
- `sql/` — funções RPC aplicadas manualmente

**Rate limit:** leituras 120/min, gravações 60/min, login/refresh/logout 10/min. Nas rotas
autenticadas a cota é **por usuário** (sessão já validada), então vários usuários atrás do mesmo
IP não dividem o limite; sem sessão conhecida (login, token novo ou inválido) vale o IP. O header
`Fly-Client-IP` só é usado quando `FLY_APP_NAME` existe (o Fly define sozinho); fora do Fly vale o
IP da conexão, para ninguém forjar o header.

**Banco:** pool de 10 conexões e `statement_timeout` de 5 s. Medido em 2026-10-08: as funções da
tela Início e do estoque levam menos de 0,5 s mesmo com 7 anos de período.

> **Pendência conhecida:** a função do banco `sessions_hub.refresh_session` falha
> em toda chamada (`column reference "expires_at" is ambiguous`), então a sessão
> não é renovada e o usuário volta ao login quando o token de 2 h expira — igual
> ao comportamento atual com a Hyperflow. A correção é na função do banco.

### Testar com o front local

Em `frontend/.env`: `VITE_AUTH_API_URL=http://localhost:8080` e `VITE_DASHBOARD_API_URL=http://localhost:8080`, depois `npm run dev`
nas duas pastas.

### Deploy no Fly (feito pelo dono da conta)

```bash
cd backend
fly launch --no-deploy --copy-config      # só na primeira vez
fly secrets set DB_URL="<URL do Session pooler do Supabase>" \
  CLIENT_ID="<mesmo VITE_BACKEND_CLIENT_ID>" \
  ALLOWED_ORIGINS="https://<domínio do front>" \
  MELHOR_ENVIO_TOKEN="<token do Melhor Envio>" MELHOR_ENVIO_EMAIL="<e-mail técnico>"
fly deploy --ha=false                     # 1 máquina (o padrão do Fly cria 2 e dobra o custo)
curl https://pharmacom-hub-api.fly.dev/health   # {"ok":true}
```

Configure os secrets do Melhor Envio **antes** de ligar `VITE_DASHBOARD_API_URL` (senão a impressão de etiquetas responde 503).
Depois, na Vercel: `VITE_AUTH_API_URL` e `VITE_DASHBOARD_API_URL` = `https://pharmacom-hub-api.fly.dev` e redeploy (cada grupo liga/desliga sozinho).
**Rollback:** remover a variável do grupo (`VITE_AUTH_API_URL` , `VITE_DASHBOARD_API_URL`, `VITE_CONTACTS_API_URL`, `VITE_PARTNERS_API_URL`, `VITE_CATALOG_API_URL` ou `VITE_INVENTORY_API_URL`) na Vercel e redeploy; aquele grupo volta para a Hyperflow.

## Segredos

Nenhum `.env` é versionado (ver `.gitignore`); apenas os `.env.example`.
Credenciais do banco ficam só em `backend/.env`, fora do alcance do Vite —
nunca use prefixo `VITE_` para elas, pois tudo com esse prefixo vai para o bundle público.

A listagem de estoque usava um `client_id`/`client_secret` fixos da Hyperflow no código do
front (sem login). Eles foram removidos: a listagem agora vai com `Authorization` + `client_id`
como as demais rotas. Esse par continua no histórico do git, então **revogue-o na Hyperflow**.
