-- Só para o Postgres de testes (Docker): o mínimo do Supabase que o schema de produção usa.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists vector with schema extensions;
-- Em produção a unaccent fica no schema public (o dump não recria a extensão).
create extension if not exists unaccent with schema public;
create extension if not exists pg_trgm with schema public;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end;
$$;

-- No Supabase, auth.role() lê o papel do JWT. Na conexão direta do backend não há JWT: null.
create schema if not exists auth;
create or replace function auth.role() returns text language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
