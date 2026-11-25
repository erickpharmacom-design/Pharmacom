-- Cadastro conta como aceite de marketing no WhatsApp.
-- O cliente aceita no cadastro (formulário do WhatsApp) e pode recusar quando quiser
-- (botão "Não quero receber" ou pelo HUB); um opt-out já registrado nunca é sobrescrito.

create or replace function crm.opt_in_on_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  with saved as (
    insert into crm.client_consents (client_id, whatsapp_marketing, source, note)
    values (new.id, 'opt_in', 'hyperflow', 'Aceite no cadastro do WhatsApp')
    on conflict (client_id) do nothing
    returning client_id
  )
  insert into crm.client_consent_events (client_id, whatsapp_marketing, source, note)
  select client_id, 'opt_in', 'hyperflow', 'Aceite no cadastro do WhatsApp' from saved;
  return new;
end;
$$;

drop trigger if exists clients_opt_in_on_signup on contacts.clients;
create trigger clients_opt_in_on_signup
  after insert on contacts.clients
  for each row execute function crm.opt_in_on_signup();

-- Clientes já cadastrados: aceite pelo cadastro, sem mexer em quem já tem consentimento registrado.
with saved as (
  insert into crm.client_consents (client_id, whatsapp_marketing, source, note)
  select c.id, 'opt_in', 'hyperflow', 'Aceite no cadastro do WhatsApp'
    from contacts.clients c
  on conflict (client_id) do nothing
  returning client_id
)
insert into crm.client_consent_events (client_id, whatsapp_marketing, source, note)
select client_id, 'opt_in', 'hyperflow', 'Aceite no cadastro do WhatsApp' from saved;
