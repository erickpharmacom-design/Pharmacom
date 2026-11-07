import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { AccessRepository } from './access.repository.js';
import {
  ACTIONS,
  AREA_KEYS,
  AREAS,
  type AreaPermissions,
  effectivePermissions,
  type EffectivePermissions,
  isAllowed,
  normalizePermissions,
  ROUTE_REQUIREMENTS,
} from './areas.js';

const ACCESS_TTL_MS = 30_000;
const WEBSITE = '/website';
// Login, renovação e logout não têm usuário ainda.
const PUBLIC_PREFIXES = ['/website/users/'];

export interface ResolvedAccess {
  isOwner: boolean;
  mustChangePassword: boolean;
  permissions: EffectivePermissions;
}

// Com senha provisória, só dá para ver as próprias permissões e trocar a senha.
const ALLOWED_BEFORE_PASSWORD_CHANGE = new Set(['/access/me', '/access/change_password']);

export function createAccessResolver(repo: AccessRepository, cache: TtlCache) {
  return {
    resolve: (userId: string) =>
      cache.get<ResolvedAccess>(`access:${userId}`, ACCESS_TTL_MS, async () => {
        const access = await repo.userAccess(userId);
        return {
          isOwner: access.is_owner,
          mustChangePassword: access.must_change_password,
          permissions: effectivePermissions(access.is_owner, access.rows),
        };
      }),
    forget: (userId: string) => cache.invalidate(`access:${userId}`),
  };
}

export type AccessResolver = ReturnType<typeof createAccessResolver>;

const FORBIDDEN = { success: false, message: 'Você não tem permissão para esta ação. Fale com o proprietário.' };

/**
 * Guard de permissão (RN-04): roda depois da sessão de cada rota de /website e recusa com 403
 * quando o usuário não tem a área e a ação que a rota exige. Rota sem regra também é recusada.
 */
export function registerPermissionGuard(app: FastifyInstance, resolver: AccessResolver) {
  app.addHook('preHandler', async (request, reply) => {
    const url = request.routeOptions.url ?? '';
    if (!url.startsWith(`${WEBSITE}/`) || PUBLIC_PREFIXES.some((prefix) => url.startsWith(prefix))) return;

    const requirement = ROUTE_REQUIREMENTS[url.slice(WEBSITE.length)];
    if (!requirement) {
      request.log.error({ url }, 'rota sem regra de permissão');
      return reply.code(403).send(FORBIDDEN);
    }
    const userId = request.sessionUserId;
    if (!userId) return reply.code(401).send({ success: false, message: 'Sessão expirada. Faça login novamente.' });

    const access = await resolver.resolve(userId);
    const path = url.slice(WEBSITE.length);
    if (access.mustChangePassword && !ALLOWED_BEFORE_PASSWORD_CHANGE.has(path)) {
      return reply.code(403).send({ success: false, code: 'password_change_required', message: 'Troque a senha provisória para continuar.' });
    }
    if (requirement === 'session') return;
    if (!isAllowed(requirement, access.isOwner, access.permissions)) return reply.code(403).send(FORBIDDEN);
  });
}

export interface AccessRoutesOptions {
  repo: AccessRepository;
  resolver: AccessResolver;
  clientId: string;
  sessions: SessionValidator;
}

const uuid = { type: 'string', pattern: '^[0-9a-fA-F-]{36}$' };
const areaPermissions = {
  type: 'object',
  required: [...ACTIONS],
  additionalProperties: false,
  properties: Object.fromEntries(ACTIONS.map((action) => [action, { type: 'boolean' }])),
};

const areasCatalog = AREAS.map(({ key, label, group, defaults }) => ({ key, label, group, defaults }));

export const accessRoutes: FastifyPluginAsync<AccessRoutesOptions> = async (app, { repo, resolver, clientId, sessions }) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  // O que o usuário logado pode fazer: o front usa para mostrar menus, telas e botões.
  app.post('/access/me', { config: READ_RATE_LIMIT }, async (request, reply) => {
    try {
      const access = await resolver.resolve(request.sessionUserId!);
      return {
        success: true,
        user_id: request.sessionUserId,
        is_owner: access.isOwner,
        must_change_password: access.mustChangePassword,
        permissions: access.permissions,
        areas: areasCatalog,
      };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  // Só o proprietário (o guard confere): usuários com as permissões efetivas de cada área.
  app.post('/access/list_users', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      const users = await repo.listUsers();
      return {
        success: true,
        areas: areasCatalog,
        users: users.map(({ rows, ...user }) => ({
          ...user,
          permissions: effectivePermissions(user.is_owner, rows),
          customized: rows.map((row) => row.area),
        })),
      };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { user_id: string; permissions: Record<string, AreaPermissions> } }>(
    '/access/save_user_permissions',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['user_id', 'permissions'],
          properties: {
            user_id: uuid,
            permissions: { type: 'object', minProperties: 1, additionalProperties: areaPermissions },
          },
        },
      },
    },
    async (request, reply) => {
      const { user_id: userId, permissions } = request.body;
      const unknown = Object.keys(permissions).filter((area) => !AREA_KEYS.has(area));
      if (unknown.length) return reply.code(400).send({ success: false, message: `Área desconhecida: ${unknown.join(', ')}.` });

      try {
        const target = (await repo.listUsers()).find((user) => user.user_id === userId);
        if (!target) return reply.code(404).send({ success: false, message: 'Usuário não encontrado.' });
        if (target.is_owner) {
          return reply.code(400).send({ success: false, message: 'O proprietário sempre tem acesso a tudo.' });
        }
        const normalized = Object.fromEntries(Object.entries(permissions).map(([area, value]) => [area, normalizePermissions(value)]));
        await repo.savePermissions(userId, normalized, request.sessionUserId!);
        resolver.forget(userId);
        const access = await resolver.resolve(userId);
        return { success: true, user_id: userId, permissions: access.permissions };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  const password = { type: 'string', minLength: 8, maxLength: 72 };

  // Novo usuário com senha provisória; e-mail de usuário removido volta a ficar ativo.
  app.post<{ Body: { email: string; password: string } }>(
    '/access/create_user',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: { email: { type: 'string', format: 'email', maxLength: 200 }, password },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await repo.createUser(request.body.email, request.body.password, request.sessionUserId!);
        if (result.status === 'exists') {
          return reply.code(409).send({ success: false, message: 'Já existe um usuário ativo com este e-mail.' });
        }
        resolver.forget(result.user_id);
        return { success: true, ...result };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // Remover nunca apaga: bloqueia o login, derruba as sessões e tira da lista.
  app.post<{ Body: { user_id: string } }>(
    '/access/remove_user',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['user_id'], properties: { user_id: uuid } } },
    },
    async (request, reply) => {
      const { user_id: userId } = request.body;
      if (userId === request.sessionUserId) {
        return reply.code(400).send({ success: false, message: 'Você não pode remover o próprio usuário.' });
      }
      try {
        const target = (await repo.listUsers()).find((user) => user.user_id === userId);
        if (!target) return reply.code(404).send({ success: false, message: 'Usuário não encontrado.' });
        if (target.is_owner) return reply.code(400).send({ success: false, message: 'Proprietário não pode ser removido.' });
        await repo.removeUser(userId, request.sessionUserId!);
        sessions.forgetUser(userId);
        resolver.forget(userId);
        return { success: true, user_id: userId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // Qualquer usuário troca a própria senha; obrigatório para quem entrou com a provisória.
  app.post<{ Body: { current_password: string; new_password: string } }>(
    '/access/change_password',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['current_password', 'new_password'],
          properties: { current_password: { type: 'string', minLength: 1, maxLength: 72 }, new_password: password },
        },
      },
    },
    async (request, reply) => {
      const { current_password: current, new_password: next } = request.body;
      if (current === next) {
        return reply.code(400).send({ success: false, message: 'A nova senha precisa ser diferente da atual.' });
      }
      try {
        const changed = await repo.changePassword(request.sessionUserId!, current, next);
        if (!changed) return reply.code(400).send({ success: false, message: 'Senha atual incorreta.' });
        resolver.forget(request.sessionUserId!);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
