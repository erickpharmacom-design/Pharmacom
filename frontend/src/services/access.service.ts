import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'admin'] as const;
export type Action = (typeof ACTIONS)[number];
export type AreaPermissions = Record<Action, boolean>;
export type Permissions = Record<string, AreaPermissions>;

export const ACTION_LABELS: Record<Action, string> = {
  view: 'Ver',
  create: 'Adicionar',
  edit: 'Editar',
  delete: 'Remover',
  admin: 'Ver como admin'
};

export interface AccessArea {
  key: string;
  label: string;
  group: string;
  defaults: AreaPermissions;
}

export interface MyAccess {
  userId: string;
  isOwner: boolean;
  /** Entrou com senha provisória: precisa trocar antes de usar o HUB. */
  mustChangePassword: boolean;
  permissions: Permissions;
  areas: AccessArea[];
}

export interface AccessUser {
  userId: string;
  email: string;
  isActive: boolean;
  isOwner: boolean;
  lastLoginAt: string | null;
  permissions: Permissions;
  /** Áreas com permissão salva (as outras seguem o padrão da área). */
  customized: string[];
}

const post = async (path: string, body: unknown, fallbackError: string) => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || fallbackError);
  return data;
};

const readPermissions = (value: unknown): Permissions => {
  const source = value && typeof value === 'object' ? (value as Record<string, Record<string, unknown>>) : {};
  return Object.fromEntries(
    Object.entries(source).map(([area, actions]) => [
      area,
      Object.fromEntries(ACTIONS.map((action) => [action, actions?.[action] === true])) as AreaPermissions
    ])
  );
};

const readAreas = (value: unknown): AccessArea[] =>
  (Array.isArray(value) ? (value as Record<string, unknown>[]) : []).map((row) => ({
    key: String(row.key ?? ''),
    label: String(row.label ?? ''),
    group: String(row.group ?? ''),
    defaults: readPermissions({ x: row.defaults }).x
  }));

export const getMyAccess = async (): Promise<MyAccess> => {
  const data = await post('/access/me', {}, 'Falha ao carregar suas permissões.');
  return {
    userId: String(data?.user_id ?? ''),
    isOwner: data?.is_owner === true,
    mustChangePassword: data?.must_change_password === true,
    permissions: readPermissions(data?.permissions),
    areas: readAreas(data?.areas)
  };
};

export const listAccessUsers = async (): Promise<{ areas: AccessArea[]; users: AccessUser[] }> => {
  const data = await post('/access/list_users', {}, 'Falha ao carregar os usuários.');
  return {
    areas: readAreas(data?.areas),
    users: (Array.isArray(data?.users) ? (data.users as Record<string, unknown>[]) : []).map((row) => ({
      userId: String(row.user_id ?? ''),
      email: String(row.email ?? ''),
      isActive: row.is_active !== false,
      isOwner: row.is_owner === true,
      lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
      permissions: readPermissions(row.permissions),
      customized: Array.isArray(row.customized) ? row.customized.map(String) : []
    }))
  };
};

export const saveUserPermissions = async (userId: string, permissions: Permissions) => {
  const data = await post('/access/save_user_permissions', { user_id: userId, permissions }, 'Falha ao salvar as permissões.');
  return readPermissions(data?.permissions);
};

/** Novo usuário com senha provisória; e-mail de usuário removido volta ativo. */
export const createUser = async (email: string, password: string) => {
  const data = await post('/access/create_user', { email, password }, 'Falha ao adicionar o usuário.');
  return { status: String(data?.status ?? 'created') as 'created' | 'reactivated', userId: String(data?.user_id ?? '') };
};

/** Remove sem apagar: bloqueia o login, encerra as sessões e some da lista. */
export const removeUser = async (userId: string) => {
  await post('/access/remove_user', { user_id: userId }, 'Falha ao remover o usuário.');
};

export const changePassword = async (currentPassword: string, newPassword: string) => {
  await post('/access/change_password', { current_password: currentPassword, new_password: newPassword }, 'Falha ao trocar a senha.');
};
