import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgContactsRepository } from '../../src/contacts/contacts.repository.js';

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

test('aniversariantes do mês: só ativos com data, ordenados pelo dia', { skip }, async () => {
  const { rows } = await pool.query<{ id: string }>('select id::text from contacts.contact_types limit 1');
  const typeId = rows[0]?.id ?? (await pool.query<{ id: string }>(`insert into contacts.contact_types (name) values ('Cliente') returning id::text`)).rows[0].id;
  await pool.query(`delete from contacts.clients where full_name like 'Niver %'`);
  await pool.query(
    `insert into contacts.clients (contact_type_id, full_name, phone, birth_date, is_active) values
       ($1, 'Niver Dia 20', '5511900000001', '1990-11-20', true),
       ($1, 'Niver Dia 3', '5511900000002', '2000-11-03', true),
       ($1, 'Niver Inativo', '5511900000003', '1990-11-05', false),
       ($1, 'Niver Outro Mês', '5511900000004', '1990-10-05', true)`,
    [typeId],
  );
  const repo = createPgContactsRepository(pool);
  const list = (await repo.birthdaysInMonth(11)).filter((row) => row.full_name.startsWith('Niver '));
  assert.deepEqual(list.map((row) => [row.full_name, row.day]), [['Niver Dia 3', 3], ['Niver Dia 20', 20]]);
  assert.equal(typeof list[0].age, 'number');
  await pool.query(`delete from contacts.clients where full_name like 'Niver %'`);
});
