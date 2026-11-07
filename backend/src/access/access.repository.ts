import type { Pool } from 'pg';
import { ACTIONS, type AreaPermissions, type PermissionRow } from './areas.js';

export interface UserAccess {
  is_owner: boolean;
  /** Senha provisória (criado ou reativado pelo proprietário): precisa trocar antes de usar o HUB. */
  must_change_password: boolean;
  rows: PermissionRow[];
}

export type CreateUserResult =
  | { status: 'created' | 'reactivated'; user_id: string }
  /** Já existe e está ativo: nada muda. */
  | { status: 'exists'; user_id: string };

export interface AccessUser {
  user_id: string;
  email: string;
  is_active: boolean;
  is_owner: boolean;
  last_login_at: string | null;
  rows: PermissionRow[];
}

export interface AccessRepository {
  userAccess(userId: string): Promise<UserAccess>;
  listUsers(): Promise<AccessUser[]>;
  /** Grava as áreas informadas (as demais ficam como estão) e registra a alteração na auditoria. */
  savePermissions(userId: string, permissions: Record<string, AreaPermissions>, changedBy: string): Promise<void>;
  /**
   * Cria o usuário com senha provisória (troca obrigatória no primeiro login). E-mail de usuário
   * removido reativa o mesmo cadastro com a nova senha provisória e as permissões no padrão.
   */
  createUser(email: string, password: string, createdBy: string): Promise<CreateUserResult>;
  /** Remove sem apagar: bloqueia o login, encerra as sessões e esconde da lista. */
  removeUser(userId: string, removedBy: string): Promise<void>;
  /** Troca a senha conferindo a atual; false se a atual estiver errada. */
  changePassword(userId: string, currentPassword: string, newPassword: string): Promise<boolean>;
}

const ROW_COLUMNS = 'area, can_view, can_create, can_edit, can_delete, can_admin';

export function createPgAccessRepository(db: Pick<Pool, 'query'>): AccessRepository {
  return {
    async userAccess(userId) {
      const { rows } = await db.query<{ is_owner: boolean; must_change_password: boolean; rows: PermissionRow[] }>(
        `select coalesce((select is_owner from hub.user_access where user_id = $1::uuid), false) as is_owner,
                coalesce((select must_change_password from hub.user_access where user_id = $1::uuid), false) as must_change_password,
                coalesce((select jsonb_agg(jsonb_build_object(
                            'area', area, 'can_view', can_view, 'can_create', can_create, 'can_edit', can_edit,
                            'can_delete', can_delete, 'can_admin', can_admin))
                            from hub.user_permissions where user_id = $1::uuid), '[]'::jsonb) as rows`,
        [userId],
      );
      return {
        is_owner: rows[0]?.is_owner ?? false,
        must_change_password: rows[0]?.must_change_password ?? false,
        rows: rows[0]?.rows ?? [],
      };
    },

    async listUsers() {
      const { rows } = await db.query<AccessUser>(
        `select u.id::text as user_id,
                u.email,
                u.is_active,
                coalesce(ua.is_owner, false) as is_owner,
                u.last_login_at,
                coalesce((select jsonb_agg(jsonb_build_object(
                            'area', p.area, 'can_view', p.can_view, 'can_create', p.can_create, 'can_edit', p.can_edit,
                            'can_delete', p.can_delete, 'can_admin', p.can_admin))
                            from hub.user_permissions p where p.user_id = u.id), '[]'::jsonb) as rows
           from sessions_hub.users u
           left join hub.user_access ua on ua.user_id = u.id
          -- Removido (ou desativado) some da lista; o cadastro continua no banco.
          where u.is_active and ua.deleted_at is null
          order by coalesce(ua.is_owner, false) desc, u.is_active desc, lower(u.email)`,
      );
      return rows;
    },

    async savePermissions(userId, permissions, changedBy) {
      const input = Object.entries(permissions).map(([area, value]) => ({
        area,
        ...Object.fromEntries(ACTIONS.map((action) => [`can_${action}`, value[action]])),
      }));
      // Um comando só: guarda o antes, grava e registra o antes/depois na auditoria.
      await db.query(
        `with input as (
           select * from jsonb_to_recordset($2::jsonb)
             as x(area text, can_view boolean, can_create boolean, can_edit boolean, can_delete boolean, can_admin boolean)
         ), before as (
           select ${ROW_COLUMNS} from hub.user_permissions
            where user_id = $1::uuid and area in (select area from input)
         ), saved as (
           insert into hub.user_permissions (user_id, ${ROW_COLUMNS}, updated_by, updated_at)
           select $1::uuid, ${ROW_COLUMNS}, $3::uuid, now() from input
           on conflict (user_id, area) do update
             set can_view = excluded.can_view, can_create = excluded.can_create, can_edit = excluded.can_edit,
                 can_delete = excluded.can_delete, can_admin = excluded.can_admin,
                 updated_by = excluded.updated_by, updated_at = now()
           returning area
         )
         insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
         select $3::uuid, 'permissions', 'edit', 'user_permissions', $1::text,
                jsonb_build_object(
                  'areas', (select count(*) from saved),
                  'before', coalesce((select jsonb_agg(to_jsonb(b)) from before b), '[]'::jsonb),
                  'after', $2::jsonb)`,
        [userId, JSON.stringify(input), changedBy],
      );
    },

    async createUser(email, password, createdBy) {
      const normalized = email.trim().toLowerCase();
      const { rows: found } = await db.query<{ id: string; is_active: boolean; deleted: boolean }>(
        `select u.id::text, u.is_active, ua.deleted_at is not null as deleted
           from sessions_hub.users u left join hub.user_access ua on ua.user_id = u.id
          where lower(u.email) = $1`,
        [normalized],
      );
      const existing = found[0];
      if (existing && existing.is_active && !existing.deleted) return { status: 'exists', user_id: existing.id };

      if (existing) {
        // Volta o mesmo cadastro: nova senha provisória, sem bloqueio, permissões no padrão.
        await db.query(
          `with reactivated as (
             update sessions_hub.users
                set is_active = true, password_hash = extensions.crypt($2, extensions.gen_salt('bf')),
                    failed_attempts = 0, locked_until = null, updated_at = now()
              where id = $1::uuid returning id
           ), access as (
             insert into hub.user_access (user_id, must_change_password, updated_by, updated_at)
             select id, true, $3::uuid, now() from reactivated
             on conflict (user_id) do update
               set must_change_password = true, deleted_at = null, deleted_by = null,
                   updated_by = excluded.updated_by, updated_at = now()
             returning user_id
           ), reset as (
             delete from hub.user_permissions where user_id in (select user_id from access) returning area
           )
           insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
           select $3::uuid, 'permissions', 'create', 'user', $1::text,
                  jsonb_build_object('email', $4::text, 'reactivated', true, 'permissions_reset', (select count(*) from reset))
             from access`,
          [existing.id, password, createdBy, normalized],
        );
        return { status: 'reactivated', user_id: existing.id };
      }

      const { rows } = await db.query<{ id: string }>(
        `with created as (
           select id from sessions_hub.create_user($1, $2)
         ), access as (
           insert into hub.user_access (user_id, must_change_password, updated_by, updated_at)
           select id, true, $3::uuid, now() from created
           returning user_id
         ), logged as (
           insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
           select $3::uuid, 'permissions', 'create', 'user', user_id::text, jsonb_build_object('email', $1::text)
             from access
         )
         select user_id::text as id from access`,
        [normalized, password, createdBy],
      );
      return { status: 'created', user_id: rows[0].id };
    },

    async removeUser(userId, removedBy) {
      await db.query(
        `with removed as (
           update sessions_hub.users set is_active = false, updated_at = now()
            where id = $1::uuid
           returning id
         ), access as (
           insert into hub.user_access (user_id, deleted_at, deleted_by, updated_by, updated_at)
           select id, now(), $2::uuid, $2::uuid, now() from removed
           on conflict (user_id) do update
             set deleted_at = now(), deleted_by = excluded.deleted_by, updated_by = excluded.updated_by, updated_at = now()
           returning user_id
         ), revoked as (
           update sessions_hub.sessions set is_revoked = true, revoked_at = now(), updated_at = now()
            where user_id = $1::uuid and not is_revoked
           returning id
         )
         insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
         select $2::uuid, 'permissions', 'delete', 'user', user_id::text,
                jsonb_build_object('revoked_sessions', (select count(*) from revoked))
           from access`,
        [userId, removedBy],
      );
    },

    async changePassword(userId, currentPassword, newPassword) {
      const { rows } = await db.query<{ id: string }>(
        `with changed as (
           update sessions_hub.users
              set password_hash = extensions.crypt($3, extensions.gen_salt('bf')), updated_at = now()
            where id = $1::uuid and is_active and password_hash = extensions.crypt($2, password_hash)
           returning id
         ), access as (
           insert into hub.user_access (user_id, must_change_password, updated_by, updated_at)
           select id, false, id, now() from changed
           on conflict (user_id) do update set must_change_password = false, updated_at = now()
           returning user_id
         ), logged as (
           insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
           select user_id, 'permissions', 'edit', 'password', user_id::text, '{}'::jsonb from access
         )
         select id::text from changed`,
        [userId, currentPassword, newPassword],
      );
      return rows.length > 0;
    },
  };
}
