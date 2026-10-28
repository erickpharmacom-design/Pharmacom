import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgPartnersRepository } from '../src/partners/partners.repository.js';
import { fakeDb } from './fake-db.js';

test('lista usa jsonb_agg e função sem argumentos', async () => {
  const db = fakeDb(() => [{ result: [{ id: 1 }] }]);
  const rows = await createPgPartnersRepository(db as never).call('getActiveAthletes', {});
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_active_athletes() t");
  assert.deepEqual(db.calls[0].params, []);
  assert.deepEqual(rows, [{ id: 1 }]);
});

test('função de texto converte lista, número e booleano como a API do Supabase fazia', async () => {
  const db = fakeDb(() => [{ result: { id: 9 } }]);
  await createPgPartnersRepository(db as never).call('createAthlete', {
    p_name: 'Bruno',
    p_product_brands: ['Landerlan', 'Pharmacom'],
    p_barter_total_cost: 1500,
    p_sponsorship_expiration_date: null,
    p_is_active: true,
    p_profile_type: 'athlete',
  });
  assert.equal(
    db.calls[0].sql,
    'select to_jsonb(t) as result from contacts.create_athlete(p_name => $1, p_product_brands => $2, p_barter_total_cost => $3, p_sponsorship_expiration_date => $4, p_is_active => $5, p_profile_type => $6) t',
  );
  assert.deepEqual(db.calls[0].params, ['Bruno', '["Landerlan","Pharmacom"]', '1500', null, 'true', 'athlete']);
});

test('campos não enviados ficam de fora para a função usar o padrão dela', async () => {
  const db = fakeDb(() => [{ result: { id: 9 } }]);
  await createPgPartnersRepository(db as never).call('createAthlete', { p_name: 'Bruno', p_product_brands: '[]' });
  assert.equal(
    db.calls[0].sql,
    'select to_jsonb(t) as result from contacts.create_athlete(p_name => $1, p_product_brands => $2) t',
  );
});

test('campos fora da assinatura são ignorados', async () => {
  const db = fakeDb(() => [{ result: { id: 9 } }]);
  await createPgPartnersRepository(db as never).call('deleteAthlete', { p_athlete_id: '3', p_hack: 'x', athlete_id: '4' });
  assert.equal(db.calls[0].sql, 'select to_jsonb(t) as result from contacts.delete_athlete(p_athlete_id => $1) t');
  assert.deepEqual(db.calls[0].params, ['3']);
});

test('função tipada usa casts jsonb, numeric e date', async () => {
  const db = fakeDb(() => [{ result: { success: true, partner_id: 5 } }]);
  const result = await createPgPartnersRepository(db as never).call('createPartnerWithProducts', {
    p_name: 'Bruno',
    p_profile_type: 'athlete',
    p_product_brands: ['Landerlan'],
    p_barter_total_cost: 1500,
    p_product_received_date: '2026-10-01',
    p_sponsorship_expiration_date: '',
    p_items: [{ product_id: 3, quantity: 2 }],
    p_user_id: '',
  });
  assert.equal(
    db.calls[0].sql,
    'select contacts.create_partner_with_products_1(p_name => $1, p_profile_type => $2, p_product_brands => $3::jsonb, p_barter_total_cost => $4::numeric, p_product_received_date => $5::date, p_sponsorship_expiration_date => $6::date, p_items => $7::jsonb, p_user_id => $8) as result',
  );
  assert.deepEqual(db.calls[0].params, [
    'Bruno', 'athlete', '["Landerlan"]', 1500, '2026-10-01', null, '[{"product_id":3,"quantity":2}]', '',
  ]);
  assert.deepEqual(result, { success: true, partner_id: 5 });
});

test('jsonb já em texto (string) é repassado sem codificar de novo', async () => {
  const db = fakeDb(() => [{ result: { success: true } }]);
  await createPgPartnersRepository(db as never).call('createPartnerProductPayment', {
    p_agreement_id: '1',
    p_partner_id: '2',
    p_items: '[{"product_id":3,"quantity":1}]',
    p_notes: '',
    p_user_id: '',
  });
  assert.deepEqual(db.calls[0].params, ['1', '2', '[{"product_id":3,"quantity":1}]', '', '']);
});

test('leads usa get_active_athlete_leads', async () => {
  const db = fakeDb(() => [{ result: [] }]);
  await createPgPartnersRepository(db as never).call('getAthleteLeads', {});
  assert.equal(db.calls[0].sql, "select coalesce(jsonb_agg(t), '[]'::jsonb) as result from contacts.get_active_athlete_leads() t");
});

test('lista vazia vira array vazio', async () => {
  const db = fakeDb(() => []);
  assert.deepEqual(await createPgPartnersRepository(db as never).call('getPartnerPaymentAccounts', {}), []);
});
