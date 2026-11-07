import assert from 'node:assert/strict';
import test from 'node:test';
import type { AccessRepository, AccessUser } from '../src/access/access.repository.js';
import { AREAS, effectivePermissions, isAllowed, ROUTE_REQUIREMENTS, type PermissionRow } from '../src/access/areas.js';
import { buildApp } from '../src/app.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

const OWNER = '00000000-0000-0000-0000-00000000000a';
const GABRIELA = '00000000-0000-0000-0000-00000000000b';

const row = (area: string, values: Partial<Omit<PermissionRow, 'area'>> = {}): PermissionRow => ({
  area,
  can_view: false,
  can_create: false,
  can_edit: false,
  can_delete: false,
  can_admin: false,
  ...values,
});

test('sem configuração: telas que já existiam abertas, áreas novas do financeiro fechadas', () => {
  const permissions = effectivePermissions(false, []);
  assert.equal(permissions.orders.view, true);
  assert.equal(permissions.orders.delete, true);
  assert.equal(permissions.orders.admin, false);
  assert.equal(permissions.dre.view, true);
  for (const area of ['cash', 'accounts', 'expenses', 'receivables', 'purchases', 'budget', 'accounting_export']) {
    assert.deepEqual(Object.values(permissions[area]), [false, false, false, false, false], area);
  }
});

test('proprietário tem tudo, inclusive ver como admin', () => {
  const permissions = effectivePermissions(true, [row('cash')]);
  assert.equal(permissions.cash.view, true);
  assert.equal(permissions.cash.admin, true);
});

test('linha salva substitui o padrão; qualquer ação liga o "ver"', () => {
  const permissions = effectivePermissions(false, [row('orders'), row('expenses', { can_create: true })]);
  assert.equal(permissions.orders.view, false);
  assert.equal(permissions.expenses.view, true);
  assert.equal(permissions.expenses.create, true);
  assert.equal(permissions.expenses.delete, false);
});

test('basta uma das áreas da rota; "owner" só para o proprietário', () => {
  const onlyDashboard = effectivePermissions(false, AREAS.filter((area) => area.key !== 'dashboard').map((area) => row(area.key)));
  assert.equal(isAllowed(ROUTE_REQUIREMENTS['/orders/get_sales'], false, onlyDashboard), true);
  assert.equal(isAllowed(ROUTE_REQUIREMENTS['/catalog/update_product'], false, onlyDashboard), false);
  assert.equal(isAllowed('owner', false, onlyDashboard), false);
  assert.equal(isAllowed('owner', true, onlyDashboard), true);
  assert.equal(isAllowed('session', false, onlyDashboard), true);
});

// ── Rotas ────────────────────────────────────────────────────────────────────

type FakeUser = { is_owner: boolean; rows: PermissionRow[]; must_change_password?: boolean; email?: string };

function makeAccessRepo(users: Record<string, FakeUser>) {
  const saves: unknown[][] = [];
  const activations: unknown[][] = [];
  const repo: AccessRepository = {
    userAccess: async (userId) => ({ must_change_password: false, ...(users[userId] ?? { is_owner: false, rows: [] }) }),
    listUsers: async () =>
      Object.entries(users).map(([user_id, user]): AccessUser => ({
        user_id,
        email: user.email ?? `${user_id.slice(-1)}@teste.local`,
        is_active: true,
        last_login_at: null,
        is_owner: user.is_owner,
        rows: user.rows,
      })),
    createUser: async (...args) => {
      activations.push(['create', ...args]);
      const existing = Object.entries(users).find(([, user]) => user.email === args[0]);
      return existing ? { status: 'exists', user_id: existing[0] } : { status: 'created', user_id: 'new-user' };
    },
    removeUser: async (...args) => {
      activations.push(['remove', ...args]);
    },
    changePassword: async (...args) => {
      activations.push(['password', ...args]);
      return args[1] === 'provisoria123';
    },
    savePermissions: async (...args) => {
      saves.push(args);
      const [userId, permissions] = args;
      users[userId].rows = Object.entries(permissions).map(([area, value]) =>
        row(area, { can_view: value.view, can_create: value.create, can_edit: value.edit, can_delete: value.delete, can_admin: value.admin }),
      );
    },
  };
  return { repo, saves, activations };
}

/** App com todas as rotas e o usuário da sessão trocado pelo informado. */
async function setup(sessionUser: string, users: Record<string, FakeUser>) {
  const auth = makeRepo({ validate: async () => ({ userId: sessionUser, expiresAt: '2099-01-01T00:00:00.000Z' }) });
  const access = makeAccessRepo(users);
  const stub = new Proxy({}, { get: () => async () => [] }) as never;
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: auth,
    dashboardRepo: makeDashboardRepo().repo,
    contactsRepo: stub,
    partnersRepo: { call: async () => [] },
    catalogRepo: stub,
    inventoryRepo: stub,
    operations: {
      rpc: (async () => null) as never,
      queue: { enqueue: async () => '1' } as never,
      metaCatalogId: 'c',
      broadcast: null,
      retryLabel: stub,
      carrierChoices: stub,
      stateCarriers: stub,
      shippingRates: stub,
    },
    alertReads: stub,
    accessRepo: access.repo,
    accountsRepo: stub,
    statementRepo: stub,
    expensesRepo: stub,
    receivablesRepo: stub,
    purchases: { repo: stub, exchangeRates: stub },
    replenishmentRepo: stub,
    financeReportsRepo: stub,
  });
  return { app, saves: access.saves, activations: access.activations };
}

const post = (app: Awaited<ReturnType<typeof setup>>['app'], url: string, payload: object = {}) =>
  app.inject({ method: 'POST', url: `/website${url}`, headers: AUTH_HEADERS, payload });

test('toda rota de /website tem regra de permissão', async () => {
  const { app } = await setup(OWNER, { [OWNER]: { is_owner: true, rows: [] } });
  const paths = [...app.printRoutes({ commonPrefix: false }).matchAll(/(\/website\/[^\s(]+) \(POST\)/g)].map((match) => match[1]);
  assert.ok(paths.length > 60, `poucas rotas encontradas: ${paths.length}`);
  const missing = paths
    .filter((path) => !path.startsWith('/website/users/'))
    .filter((path) => !ROUTE_REQUIREMENTS[path.slice('/website'.length)]);
  assert.deepEqual(missing, []);
  await app.close();
});

test('usuário sem a área recebe 403; com ela, a rota segue', async () => {
  const users = { [GABRIELA]: { is_owner: false, rows: [row('inventory')] } };
  const { app } = await setup(GABRIELA, users);
  const denied = await post(app, '/inventory/get_stock_movements', { start_date: '2026-11-01', end_date: '2026-11-07' });
  assert.equal(denied.statusCode, 403);
  assert.match(denied.json().message, /permissão/);
  const allowed = await post(app, '/dashboard/get_abc_curve');
  assert.equal(allowed.statusCode, 200);
  await app.close();
});

test('só o proprietário lista usuários e altera permissões', async () => {
  const users = {
    [OWNER]: { is_owner: true, rows: [] },
    [GABRIELA]: { is_owner: false, rows: [] },
  };
  const asGabriela = await setup(GABRIELA, users);
  assert.equal((await post(asGabriela.app, '/access/list_users')).statusCode, 403);
  assert.equal(
    (await post(asGabriela.app, '/access/save_user_permissions', { user_id: GABRIELA, permissions: { cash: { view: true, create: false, edit: false, delete: false, admin: false } } })).statusCode,
    403,
  );
  const me = await post(asGabriela.app, '/access/me');
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().is_owner, false);
  assert.equal(me.json().permissions.cash.view, false);
  await asGabriela.app.close();

  const asOwner = await setup(OWNER, users);
  const list = await post(asOwner.app, '/access/list_users');
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().users.length, 2);
  const saved = await post(asOwner.app, '/access/save_user_permissions', {
    user_id: GABRIELA,
    permissions: { expenses: { view: false, create: true, edit: false, delete: false, admin: false } },
  });
  assert.equal(saved.statusCode, 200);
  // Lançar despesa liga o "ver" da área.
  assert.deepEqual(saved.json().permissions.expenses, { view: true, create: true, edit: false, delete: false, admin: false });
  assert.deepEqual(asOwner.saves[0][2], OWNER);
  await asOwner.app.close();
});

test('salvar recusa área desconhecida e não mexe no proprietário', async () => {
  const users = { [OWNER]: { is_owner: true, rows: [] }, [GABRIELA]: { is_owner: false, rows: [] } };
  const { app, saves } = await setup(OWNER, users);
  const perms = { view: true, create: false, edit: false, delete: false, admin: false };
  assert.equal((await post(app, '/access/save_user_permissions', { user_id: GABRIELA, permissions: { foo: perms } })).statusCode, 400);
  assert.equal((await post(app, '/access/save_user_permissions', { user_id: OWNER, permissions: { cash: perms } })).statusCode, 400);
  assert.equal(saves.length, 0);
  await app.close();
});

test('remover usuário: só o proprietário, nunca a si mesmo nem outro proprietário', async () => {
  const OTHER_OWNER = '00000000-0000-0000-0000-00000000000c';
  const users = {
    [OWNER]: { is_owner: true, rows: [] },
    [OTHER_OWNER]: { is_owner: true, rows: [] },
    [GABRIELA]: { is_owner: false, rows: [] },
  };
  const asGabriela = await setup(GABRIELA, users);
  assert.equal((await post(asGabriela.app, '/access/remove_user', { user_id: OWNER })).statusCode, 403);
  await asGabriela.app.close();

  const { app, activations } = await setup(OWNER, users);
  assert.equal((await post(app, '/access/remove_user', { user_id: OWNER })).statusCode, 400);
  assert.equal((await post(app, '/access/remove_user', { user_id: OTHER_OWNER })).statusCode, 400);
  assert.equal((await post(app, '/access/remove_user', { user_id: GABRIELA })).statusCode, 200);
  assert.deepEqual(activations, [['remove', GABRIELA, OWNER]]);
  await app.close();
});

test('criar usuário: senha de 8+ caracteres, e-mail válido; e-mail ativo repetido dá 409', async () => {
  const users = { [OWNER]: { is_owner: true, rows: [] }, [GABRIELA]: { is_owner: false, rows: [], email: 'gabi@pharmacom.com' } };
  const { app, activations } = await setup(OWNER, users);
  assert.equal((await post(app, '/access/create_user', { email: 'novo@pharmacom.com', password: '123' })).statusCode, 400);
  assert.equal((await post(app, '/access/create_user', { email: 'sem-arroba', password: 'provisoria123' })).statusCode, 400);
  const created = await post(app, '/access/create_user', { email: 'novo@pharmacom.com', password: 'provisoria123' });
  assert.equal(created.statusCode, 200);
  assert.equal(created.json().status, 'created');
  assert.equal((await post(app, '/access/create_user', { email: 'gabi@pharmacom.com', password: 'provisoria123' })).statusCode, 409);
  assert.deepEqual(activations[0], ['create', 'novo@pharmacom.com', 'provisoria123', OWNER]);
  await app.close();
});

test('senha provisória: só /access/me e a troca de senha liberadas até trocar', async () => {
  const users = { [GABRIELA]: { is_owner: false, rows: [], must_change_password: true } };
  const { app } = await setup(GABRIELA, users);
  const blocked = await post(app, '/dashboard/get_abc_curve');
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.json().code, 'password_change_required');
  assert.equal((await post(app, '/access/me')).json().must_change_password, true);

  assert.equal((await post(app, '/access/change_password', { current_password: 'provisoria123', new_password: 'provisoria123' })).statusCode, 400);
  assert.equal((await post(app, '/access/change_password', { current_password: 'errada', new_password: 'minhaSenha!9' })).statusCode, 400);
  users[GABRIELA].must_change_password = false;
  assert.equal((await post(app, '/access/change_password', { current_password: 'provisoria123', new_password: 'minhaSenha!9' })).statusCode, 200);
  assert.equal((await post(app, '/dashboard/get_abc_curve')).statusCode, 200);
  await app.close();
});
