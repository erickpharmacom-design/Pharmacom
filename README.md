# Pharmacom HUB — Management

```
frontend/   App web (React + Vite + Tailwind), deploy na Vercel
backend/    Banco Supabase: migrations e SQL (RPCs)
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

```bash
cd backend
cp .env.example .env   # DB_URL e PROJECT_REF
```

- `supabase/migrations/` — migrations do Supabase CLI
- `sql/` — funções RPC aplicadas manualmente

## Segredos

Nenhum `.env` é versionado (ver `.gitignore`); apenas os `.env.example`.
Credenciais do banco ficam só em `backend/.env`, fora do alcance do Vite —
nunca use prefixo `VITE_` para elas, pois tudo com esse prefixo vai para o bundle público.
