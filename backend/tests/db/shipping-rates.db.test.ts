import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgShippingRates } from '../../src/shipping/shipping-rates.js';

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
beforeEach(async () => {
  if (!url) return;
  await pool.query('truncate orders.shipping_rates, hub.shipping_state_rates');
  await pool.query(
    `insert into orders.shipping_rates (uf, city, cep, shipping_value, carrier_name) values
       ('MG', 'Uberlândia', '38400000', 40, 'Jadlog'),
       ('MG', 'Ubá', '36500000', 40, 'Jadlog'),
       ('MG', 'Ubá', '36500001', 40, 'Jadlog'),
       ('MG', 'Belo Horizonte', '30000000', 40, 'Jadlog'),
       ('SP', 'São Paulo', '01000001', 40, 'Correios / Jadlog')`,
  );
  await pool.query(`insert into hub.shipping_state_rates (uf, shipping_value) values ('MG', 40), ('SP', 40)`);
});

const cityValue = async (uf: string, city: string) =>
  (await pool.query('select shipping_value, custom from orders.shipping_rates where uf = $1 and city = $2', [uf, city])).rows.map((row) => [
    Number(row.shipping_value),
    row.custom,
  ]);

test('cidade com valor próprio não muda quando o estado muda', { skip }, async () => {
  const rates = createPgShippingRates(pool);
  assert.equal(await rates.saveCity('MG', 'uberlandia', 35), true); // sem acento e minúscula
  const { updatedCities } = await rates.saveState('MG', 45, 'user-1');
  assert.equal(updatedCities, 3); // Ubá (2 CEPs) e Belo Horizonte
  assert.deepEqual(await cityValue('MG', 'Uberlândia'), [[35, true]]);
  assert.deepEqual(await cityValue('MG', 'Ubá'), [[45, false], [45, false]]);
  assert.deepEqual(await cityValue('SP', 'São Paulo'), [[40, false]]);
});

test('voltar ao valor do estado', { skip }, async () => {
  const rates = createPgShippingRates(pool);
  await rates.saveCity('MG', 'Uberlândia', 35);
  await rates.saveState('MG', 50, null);
  assert.equal(await rates.saveCity('MG', 'Uberlândia', null), true);
  assert.deepEqual(await cityValue('MG', 'Uberlândia'), [[50, false]]);
  assert.equal(await rates.saveCity('MG', 'Cidade Inexistente', 10), false);
});

test('lista estados, cidades e o frete sugerido', { skip }, async () => {
  const rates = createPgShippingRates(pool);
  await rates.saveCity('MG', 'Uberlândia', 35);
  const states = await rates.listStates();
  assert.deepEqual(states.find((state) => state.uf === 'MG'), { uf: 'MG', shippingValue: 40, cities: 3, customCities: 1 });
  const cities = await rates.listCities('MG');
  assert.deepEqual(cities.map((item) => item.city), ['Belo Horizonte', 'Ubá', 'Uberlândia']);
  assert.deepEqual(await rates.rateFor('MG', 'UBERLANDIA'), { shippingValue: 35, source: 'city' });
  assert.deepEqual(await rates.rateFor('MG', 'Cidade Nova'), { shippingValue: 40, source: 'state' });
  assert.equal(await rates.rateFor('RJ', 'Niterói'), null);
});

test('o checkout do WhatsApp (get_shipping_rate_by_city) já enxerga o valor novo', { skip }, async () => {
  const rates = createPgShippingRates(pool);
  await rates.saveCity('MG', 'Uberlândia', 32.5);
  const { rows } = await pool.query("select shipping_value from orders.get_shipping_rate_by_city('Uberlândia', 'MG')");
  assert.equal(Number(rows[0].shipping_value), 32.5);
});

test('J&T Express é aceita nas tabelas de transportadora', { skip }, async () => {
  await pool.query("insert into hub.state_carriers (state, carrier) values ('SP', 'jt') on conflict (state) do update set carrier = 'jt'");
  await pool.query("insert into hub.carrier_choices (phone, carrier, expires_at) values ('11999990000', 'jt', now() + interval '1 day') on conflict (phone) do update set carrier = 'jt'");
  await assert.rejects(pool.query("insert into hub.state_carriers (state, carrier) values ('RJ', 'fedex')"));
  await pool.query("delete from hub.state_carriers where state = 'SP'; delete from hub.carrier_choices where phone = '11999990000'");
});
