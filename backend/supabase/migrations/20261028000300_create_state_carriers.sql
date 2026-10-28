-- Transportadora padrão por estado (tela Envios). Começa igual à regra que estava no
-- código (e no fluxo da Hyperflow): Jadlog nos estados abaixo, Loggi (com fallback
-- para os Correios) nos demais. Sem linha para o estado, o backend usa essa mesma regra.
create table if not exists hub.state_carriers (
  state char(2) primary key check (state in (
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
  )),
  carrier text not null check (carrier in ('jadlog', 'loggi', 'correios')),
  updated_by text,
  updated_at timestamptz not null default now()
);

insert into hub.state_carriers (state, carrier)
select uf, case when uf in ('RJ','MG','GO','MT','TO','BA','PI','MA','PA','RO','AM','AC','RR','AP','CE','RN')
                then 'jadlog' else 'loggi' end
  from unnest(array[
    'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
  ]) as uf
on conflict (state) do nothing;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on hub.state_carriers from anon, authenticated';
  end if;
end;
$$;
