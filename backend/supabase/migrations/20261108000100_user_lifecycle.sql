-- Usuários do HUB criados e removidos pelo proprietário (tela Permissões).
-- Remover nunca apaga: desativa o login e marca deleted_at (some da lista). Usuário criado ou
-- reativado com senha provisória troca a senha obrigatoriamente no primeiro login.

alter table hub.user_access add column if not exists must_change_password boolean not null default false;
alter table hub.user_access add column if not exists deleted_at timestamptz;
alter table hub.user_access add column if not exists deleted_by uuid;

