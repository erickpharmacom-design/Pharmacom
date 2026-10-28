-- Infraestrutura do backend próprio (substitui a orquestração da Hyperflow).
-- Schema separado: nada aqui altera tabelas ou funções existentes.
create schema if not exists hub;

-- Fila de tarefas: webhooks, etiquetas, mensagens e rotinas agendadas rodam a partir daqui.
-- Sobrevive a reinício do servidor e guarda tentativas e erros de cada etapa.
create table if not exists hub.jobs (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 8 check (max_attempts > 0),
  run_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  result jsonb,
  -- Mesma chave = mesma tarefa (ex.: o mesmo webhook reenviado não gera duas etiquetas).
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists jobs_pending_run_at_idx on hub.jobs (run_at, id) where status = 'pending';
create index if not exists jobs_running_locked_at_idx on hub.jobs (locked_at) where status = 'running';
create index if not exists jobs_kind_status_idx on hub.jobs (kind, status);

-- Corpo bruto de cada webhook recebido, antes de qualquer processamento.
create table if not exists hub.webhook_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_key text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  unique (provider, event_key)
);

-- Tokens de integrações que expiram (ex.: Melhor Envio), renovados pelo backend.
create table if not exists hub.integration_tokens (
  provider text primary key,
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Etapa de cada envio no Melhor Envio. Uma nova tentativa continua de onde parou:
-- nunca coloca no carrinho nem compra a mesma etiqueta duas vezes.
create table if not exists hub.shipments (
  sale_order_id bigint primary key,
  stage text not null check (stage in ('carted', 'purchased', 'generated', 'saved')),
  melhor_envio_order_id text not null,
  carrier_rule text,
  selected_quote jsonb,
  tracking_code text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No Supabase, os papéis da API pública não enxergam este schema.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema hub from anon, authenticated';
    execute 'revoke all on all tables in schema hub from anon, authenticated';
  end if;
end;
$$;
