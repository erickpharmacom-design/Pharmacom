import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgContactsRepository } from '../src/contacts/contacts.repository.js';
import { fakeDb } from './fake-db.js';

const CLIENT = {
  contact_type_id: '1',
  seller_id: '2',
  full_name: 'Ana Souza',
  cpf: '12345678901',
  birth_date: '1990-05-01',
  email: 'ana@x.com',
  phone: '5511999990000',
  contact_source: 'instagram',
  notes: '',
  main_street: 'Rua A',
  main_number: '10',
  main_neighborhood: 'Centro',
  main_city: 'São Paulo',
  main_state: 'SP',
  main_zip_code: '01001000',
  main_complement: '',
  delivery_street: 'Rua A',
  delivery_number: '10',
  delivery_neighborhood: 'Centro',
  delivery_city: 'São Paulo',
  delivery_state: 'SP',
  delivery_zip_code: '01001000',
  delivery_complement: '',
};

const CLIENT_PARAMS = [
  '1', '2', 'Ana Souza', '12345678901', '1990-05-01', 'ana@x.com', '5511999990000', 'instagram', '',
  'Rua A', '10', 'Centro', 'São Paulo', 'SP', '01001000', '',
  'Rua A', '10', 'Centro', 'São Paulo', 'SP', '01001000', '',
];

const SUPPLIER = {
  contact_type_id: '3',
  company_name: 'Lab LTDA',
  trade_name: 'Lab',
  document: '12345678000199',
  email: 'lab@x.com',
  phone: '551133334444',
  contact_name: 'Rui',
  contact_source: 'site',
  notes: '',
  street: 'Av B',
  number: '20',
  neighborhood: 'Bairro',
  city: 'Campinas',
  state: 'SP',
  zip_code: '13000000',
  complement: '',
};

const SUPPLIER_PARAMS = [
  '3', 'Lab LTDA', 'Lab', '12345678000199', 'lab@x.com', '551133334444', 'Rui', 'site', '',
  'Av B', '20', 'Bairro', 'Campinas', 'SP', '13000000', '',
];

const clientArgs = (extra = '') =>
  'p_contact_type_id => $1::bigint, p_seller_id => $2::bigint, p_full_name => $3, p_cpf => $4, ' +
  'p_birth_date => $5::date, p_email => $6, p_phone => $7, p_contact_source => $8, p_notes => $9, ' +
  'p_main_street => $10, p_main_number => $11, p_main_neighborhood => $12, p_main_city => $13, ' +
  'p_main_state => $14, p_main_zip_code => $15, p_main_complement => $16, p_delivery_street => $17, ' +
  'p_delivery_number => $18, p_delivery_neighborhood => $19, p_delivery_city => $20, ' +
  'p_delivery_state => $21, p_delivery_zip_code => $22, p_delivery_complement => $23' +
  extra;

const supplierArgs = (extra = '') =>
  'p_contact_type_id => $1::bigint, p_company_name => $2, p_trade_name => $3, p_document => $4, ' +
  'p_email => $5, p_phone => $6, p_contact_name => $7, p_contact_source => $8, p_notes => $9, ' +
  'p_street => $10, p_number => $11, p_neighborhood => $12, p_city => $13, p_state => $14, ' +
  'p_zip_code => $15, p_complement => $16' +
  extra;

test('getClients usa get_clients com página, limite e id', async () => {
  const db = fakeDb(() => [{ result: [{ id: 1 }] }]);
  const rows = await createPgContactsRepository(db as never).getClients({ page: 2, limit: 30, clientId: 7 });
  assert.equal(
    db.calls[0].sql,
    "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_clients(p_page => $1, p_limit => $2, p_client_id => $3::bigint) t",
  );
  assert.deepEqual(db.calls[0].params, [2, 30, 7]);
  assert.deepEqual(rows, [{ id: 1 }]);
});

test('createClient chama create_client com todos os campos e is_active', async () => {
  const db = fakeDb(() => [{ result: { id: 9 } }]);
  const row = await createPgContactsRepository(db as never).createClient({ ...CLIENT, is_active: false });
  assert.equal(db.calls[0].sql, `select to_jsonb(r) as result from contacts.create_client(${clientArgs(', p_is_active => $24::boolean')}) r`);
  assert.deepEqual(db.calls[0].params, [...CLIENT_PARAMS, false]);
  assert.deepEqual(row, { id: 9 });
});

test('createOrUpdateClient chama create_or_update_client', async () => {
  const db = fakeDb(() => [{ result: { id: 9 } }]);
  await createPgContactsRepository(db as never).createOrUpdateClient(CLIENT);
  assert.equal(db.calls[0].sql, `select to_jsonb(r) as result from contacts.create_or_update_client(${clientArgs()}) r`);
  assert.deepEqual(db.calls[0].params, CLIENT_PARAMS);
});

test('campos vazios de id e data viram null; ausentes viram null', async () => {
  const db = fakeDb(() => [{ result: { id: 9 } }]);
  await createPgContactsRepository(db as never).createOrUpdateClient({ ...CLIENT, seller_id: '', birth_date: '', notes: undefined });
  const params = db.calls[0].params;
  assert.equal(params[1], null);
  assert.equal(params[4], null);
  assert.equal(params[8], null);
});

test('deactivateClient devolve success e message da função', async () => {
  const db = fakeDb(() => [{ success: true, message: 'Cliente inativado' }]);
  const result = await createPgContactsRepository(db as never).deactivateClient(5);
  assert.equal(db.calls[0].sql, 'select success, message from contacts.deactivate_client($1::bigint)');
  assert.deepEqual(db.calls[0].params, [5]);
  assert.deepEqual(result, { success: true, message: 'Cliente inativado' });
});

test('getSuppliers usa os padrões da função', async () => {
  const db = fakeDb(() => [{ result: [{ id: 1 }] }]);
  const rows = await createPgContactsRepository(db as never).getSuppliers();
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_suppliers(p_limit => 1000) t");
  assert.deepEqual(rows, [{ id: 1 }]);
});

test('createSupplier e createOrUpdateSupplier usam as funções existentes', async () => {
  const db = fakeDb(() => [{ result: { id: 3 } }]);
  const repo = createPgContactsRepository(db as never);
  await repo.createSupplier({ ...SUPPLIER, is_active: true });
  await repo.createOrUpdateSupplier(SUPPLIER);
  assert.equal(db.calls[0].sql, `select to_jsonb(r) as result from contacts.create_supplier(${supplierArgs(', p_is_active => $17::boolean')}) r`);
  assert.deepEqual(db.calls[0].params, [...SUPPLIER_PARAMS, true]);
  assert.equal(db.calls[1].sql, `select to_jsonb(r) as result from contacts.create_or_update_supplier(${supplierArgs()}) r`);
  assert.deepEqual(db.calls[1].params, SUPPLIER_PARAMS);
});

test('deactivateSupplier usa deactivate_supplier', async () => {
  const db = fakeDb(() => [{ success: false, message: 'Fornecedor não encontrado' }]);
  const result = await createPgContactsRepository(db as never).deactivateSupplier(8);
  assert.equal(db.calls[0].sql, 'select success, message from contacts.deactivate_supplier($1::bigint)');
  assert.deepEqual(result, { success: false, message: 'Fornecedor não encontrado' });
});

test('getSellers repassa os filtros p_*', async () => {
  const db = fakeDb(() => [{ result: [{ id: 1, name: 'Erick' }] }]);
  const rows = await createPgContactsRepository(db as never).getSellers({
    id: null, name: null, email: null, phone: null, isActive: null, limit: 100, offset: 0,
  });
  assert.equal(
    db.calls[0].sql,
    "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_sellers(p_id => $1::bigint, p_name => $2, p_email => $3, p_phone => $4, p_is_active => $5::boolean, p_limit => $6, p_offset => $7) t",
  );
  assert.deepEqual(db.calls[0].params, [null, null, null, null, null, 100, 0]);
  assert.deepEqual(rows, [{ id: 1, name: 'Erick' }]);
});
