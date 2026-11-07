import type { Pool } from 'pg';
import { ACTIONS, type AreaPermissions, type PermissionRow } from './areas.js';

export interface UserAccess {
  is_owner: boolean;
  rows: PermissionRow[];
}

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
  /** Ativa ou desativa o login (nunca apaga). Desativar encerra as sessões abertas. Registra na auditoria. */
  setUserActive(userId: string, active: boolean, changedBy: string): Promise<void>;
}

const ROW_COLUMNS = 'area, can_view, can_create, can_edit, can_delete, can_admin';

export function createPgAccessRepository(db: Pick<Pool, 'query'>): AccessRepository {
  return {
    async userAccess(userId) {
      const { rows } = await db.query<{ is_owner: boolean; rows: PermissionRow[] }>(
        `select coalesce((select is_owner from hub.user_access where user_id = $1::uuid), false) as is_owner,
                coalesce((select jsonb_agg(jsonb_build_object(
                            'area', area, 'can_view', can_view, 'can_create', can_create, 'can_edit', can_edit,
                            'can_delete', can_delete, 'can_admin', can_admin))
                            from hub.user_permissions where user_id = $1::uuid), '[]'::jsonb) as rows`,
        [userId],
      );
      return { is_owner: rows[0]?.is_owner ?? false, rows: rows[0]?.rows ?? [] };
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

    async setUserActive(userId, active, changedBy) {
      await db.query(
        `with changed as (
           update sessions_hub.users set is_active = $2, updated_at = now()
            where id = $1::uuid and is_active <> $2
           returning id
         ), revoked as (
           update sessions_hub.sessions set is_revoked = true, revoked_at = now(), updated_at = now()
            where user_id = $1::uuid and not is_revoked and not $2
           returning id
         )
         insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
         select $3::uuid, 'permissions', 'edit', 'user', $1::text,
                jsonb_build_object('is_active', $2, 'revoked_sessions', (select count(*) from revoked))
           from changed`,
        [userId, active, changedBy],
      );
    },
  };
}
