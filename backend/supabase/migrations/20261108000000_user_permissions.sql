-- Permissões por usuário e área (docs/financeiro/regras-de-negocio.md, RN-01 a RN-07).
-- Usuário sem linha numa área usa o padrão da área (definido no backend): as telas que já existiam
-- continuam abertas para todos e as áreas novas do financeiro começam fechadas. O proprietário tem tudo.

create table if not exists hub.user_access (
  user_id uuid primary key references sessions_hub.users (id) on delete cascade,
  -- Só o proprietário altera permissões (RN-03).
  is_owner boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists hub.user_permissions (
  user_id uuid not null references sessions_hub.users (id) on delete cascade,
  area text not null check (area ~ '^[a-z_]+$'),
  can_view boolean not null default false,
  can_create boolean not null default false,
  can_edit boolean not null default false,
  can_delete boolean not null default false,
  -- "Ver como admin": libera o que é restrito dentro da área (RN-02).
  can_admin boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (user_id, area)
);

-- Quem criou, editou ou removeu o quê e quando (RN-07). Começa com as alterações de permissão;
-- as telas do financeiro gravam aqui também.
create table if not exists hub.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid,
  area text not null,
  action text not null check (action in ('create', 'edit', 'delete')),
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_area_created_idx on hub.audit_log (area, created_at desc);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on hub.user_access, hub.user_permissions, hub.audit_log from anon, authenticated';
  end if;
end;
$$;

alter table hub.user_access enable row level security;
alter table hub.user_permissions enable row level security;
alter table hub.audit_log enable row level security;
