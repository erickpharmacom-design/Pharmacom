-- Transportadora escolhida no "Enviar catálogo": o pedido só nasce quando o cliente
-- finaliza o carrinho, então a escolha fica guardada pelo telefone até o pagamento.
-- A etiqueta usa a escolha (e apaga) se ela ainda estiver valendo; senão, vale a regra do estado.
create table if not exists hub.carrier_choices (
  phone text primary key,
  carrier text not null check (carrier in ('jadlog', 'loggi', 'correios')),
  chosen_by text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on hub.carrier_choices from anon, authenticated';
  end if;
end;
$$;
