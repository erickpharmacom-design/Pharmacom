-- 1) J&T Express como transportadora (escolha na venda e regra por estado).
alter table hub.carrier_choices drop constraint if exists carrier_choices_carrier_check;
alter table hub.carrier_choices
  add constraint carrier_choices_carrier_check check (carrier in ('jadlog', 'loggi', 'correios', 'jt'));
alter table hub.state_carriers drop constraint if exists state_carriers_carrier_check;
alter table hub.state_carriers
  add constraint state_carriers_carrier_check check (carrier in ('jadlog', 'loggi', 'correios', 'jt'));

-- 2) Valor do frete por estado e por cidade (tela Envios).
-- orders.shipping_rates continua sendo a fonte do valor de cada cidade (o checkout do WhatsApp lê
-- dela via orders.get_shipping_rate_by_city). "custom" marca a cidade com valor próprio: mudar o
-- valor do estado não sobrescreve essas.
alter table orders.shipping_rates add column if not exists custom boolean not null default false;

create table if not exists hub.shipping_state_rates (
  uf char(2) primary key check (uf = upper(uf)),
  shipping_value numeric(12,2) not null check (shipping_value >= 0),
  updated_by text,
  updated_at timestamptz not null default now()
);

-- Valor de cada estado = o mais comum entre as cidades dele hoje.
insert into hub.shipping_state_rates (uf, shipping_value)
select uf, mode() within group (order by shipping_value)
  from orders.shipping_rates
 group by uf
on conflict (uf) do nothing;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on hub.shipping_state_rates from anon, authenticated';
  end if;
end;
$$;
