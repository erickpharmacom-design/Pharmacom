-- Pontos de atenção (sino) marcados como lidos, por usuário: a leitura acompanha a pessoa
-- em qualquer aparelho. A assinatura muda quando o alerta muda (ex.: 7 → 9 esgotados),
-- então um alerta alterado volta a aparecer como não lido.
create table if not exists hub.alert_reads (
  user_id uuid not null,
  signature text not null,
  read_at timestamptz not null default now(),
  primary key (user_id, signature)
);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on hub.alert_reads from anon, authenticated';
  end if;
end;
$$;
