import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgAccessRepository } from '../../src/access/access.repository.js';
import { effectivePermissions } from '../../src/access/areas.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url });
});
after(async () => pool?.end());

test('permissões: proprietário, gravação por área e auditoria com antes/depois', { skip }, async () => {
  const db = await pool.connect();
  try {
    await db.query('begin');
    const repo = createPgAccessRepository(db);
    const user = async (email: string) =>
      (await db.query<{ id: string }>(`insert into sessions_hub.users (email, password_hash) values ($1, 'x') returning id`, [email])).rows[0].id;
    const owner = await user('dono@teste.local');
    const cfo = await user('cfo@teste.local');
    await db.query(`insert into hub.user_access (user_id, is_owner) values ($1, true)`, [owner]);

    assert.deepEqual(await repo.userAccess(cfo), { is_owner: false, must_change_password: false, rows: [] });
    assert.equal((await repo.userAccess(owner)).is_owner, true);

    const off = { view: false, create: false, edit: false, delete: false, admin: false };
    await repo.savePermissions(cfo, { expenses: { ...off, view: true, create: true }, cash: off }, owner);
    await repo.savePermissions(cfo, { expenses: { ...off, view: true, create: true, edit: true } }, owner);

    const access = await repo.userAccess(cfo);
    const permissions = effectivePermissions(access.is_owner, access.rows);
    assert.deepEqual(permissions.expenses, { view: true, create: true, edit: true, delete: false, admin: false });
    assert.equal(permissions.cash.view, false);
    assert.equal(permissions.orders.view, true, 'área sem linha continua no padrão');

    const users = await repo.listUsers();
    const listed = users.filter((item) => ['dono@teste.local', 'cfo@teste.local'].includes(item.email));
    assert.deepEqual(listed.map((item) => [item.email, item.is_owner]), [['dono@teste.local', true], ['cfo@teste.local', false]]);

    const { rows: audit } = await db.query(
      `select user_id::text, area, action, entity_id, details from hub.audit_log where entity_id = $1 order by id`,
      [cfo],
    );
    assert.equal(audit.length, 2);
    assert.equal(audit[0].user_id, owner);
    assert.equal(audit[0].area, 'permissions');
    assert.deepEqual(audit[0].details.before, []);
    assert.equal(audit[1].details.before[0].can_edit, false);
    assert.equal(audit[1].details.after[0].can_edit, true);

    // Remover: continua no banco, inativo, some da lista, sessões revogadas.
    await db.query(
      `insert into sessions_hub.sessions (user_id, access_token_hash, refresh_token_hash, expires_at) values ($1, 'a', 'r', now() + interval '1 day')`,
      [cfo],
    );
    await repo.removeUser(cfo, owner);
    const { rows: state } = await db.query(
      `select u.is_active, ua.deleted_at is not null as deleted,
              (select bool_and(is_revoked) from sessions_hub.sessions where user_id = u.id) as revoked
         from sessions_hub.users u join hub.user_access ua on ua.user_id = u.id where u.id = $1`,
      [cfo],
    );
    assert.deepEqual(state[0], { is_active: false, deleted: true, revoked: true });
    assert.equal((await repo.listUsers()).some((item) => item.user_id === cfo), false);

    // Mesmo e-mail de novo: reativa o cadastro com senha provisória e permissões no padrão.
    const again = await repo.createUser('CFO@teste.local ', 'provisoria123', owner);
    assert.deepEqual(again, { status: 'reactivated', user_id: cfo });
    const reactivated = await repo.userAccess(cfo);
    assert.deepEqual([reactivated.must_change_password, reactivated.rows], [true, []]);
    assert.equal((await repo.createUser('cfo@teste.local', 'outra12345', owner)).status, 'exists');

    // Novo usuário: criado com troca obrigatória.
    const fresh = await repo.createUser('novo@teste.local', 'provisoria123', owner);
    assert.equal(fresh.status, 'created');
    assert.equal((await repo.userAccess(fresh.user_id)).must_change_password, true);

    // Troca de senha: confere a atual e libera o acesso.
    assert.equal(await repo.changePassword(fresh.user_id, 'errada', 'nova12345!'), false);
    assert.equal(await repo.changePassword(fresh.user_id, 'provisoria123', 'nova12345!'), true);
    assert.equal((await repo.userAccess(fresh.user_id)).must_change_password, false);
    const { rows: login } = await db.query(
      `select password_hash = extensions.crypt('nova12345!', password_hash) as ok from sessions_hub.users where id = $1`,
      [fresh.user_id],
    );
    assert.equal(login[0].ok, true);

    const { rows: log } = await db.query(
      `select action, entity, details from hub.audit_log where entity in ('user', 'password') and entity_id in ($1, $2) order by id`,
      [cfo, fresh.user_id],
    );
    assert.deepEqual(log.map((item) => [item.action, item.entity]), [
      ['delete', 'user'],
      ['create', 'user'],
      ['create', 'user'],
      ['edit', 'password'],
    ]);
    assert.equal(log[1].details.reactivated, true);
  } finally {
    await db.query('rollback');
    db.release();
  }
});
