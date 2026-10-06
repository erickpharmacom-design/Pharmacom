-- Atletas patrocinados: cadastro, edição e exclusão de atletas que recebem
-- produtos em permuta em troca de divulgação/vendas.
create table if not exists public.athletes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text not null,
  quantity_delivered integer not null default 0,
  total_barter_cost numeric(12, 2) not null default 0,
  sponsorship_due_date date,
  sales_generated numeric(12, 2) not null default 0,
  orders_generated_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_athletes_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists athletes_set_updated_at on public.athletes;
create trigger athletes_set_updated_at
  before update on public.athletes
  for each row
  execute function public.set_athletes_updated_at();

-- O app acessa o Supabase apenas com a chave publishable (anon), sem sessão de
-- auth do Supabase (a autenticação de usuário é feita por um backend próprio).
-- Por isso liberamos a tabela para o papel anon, no mesmo modelo já usado pelo
-- bucket de storage "public-products".
alter table public.athletes enable row level security;

drop policy if exists "Allow anon full access to athletes" on public.athletes;
create policy "Allow anon full access to athletes"
  on public.athletes
  for all
  to anon, authenticated
  using (true)
  with check (true);
