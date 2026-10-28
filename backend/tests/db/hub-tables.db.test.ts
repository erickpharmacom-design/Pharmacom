import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createMelhorEnvioTokenStore } from '../../src/melhor-envio/token-store.js';
import { createPgPaymentsRepository } from '../../src/payments/payments.repository.js';
import { createPgCarrierChoices } from '../../src/shipping/carrier-choices.js';
import { createPgShippingRepository } from '../../src/shipping/shipping.repository.js';
import { createPgStateCarriers } from '../../src/shipping/state-carriers.js';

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
  if (url) await pool.query('truncate hub.shipments, hub.webhook_events, hub.integration_tokens, hub.carrier_choices');
});

const jwt = (exp: number) =>
  `x.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.y`;

test('webhook repetido é gravado uma vez só', { skip }, async () => {
  const repo = createPgPaymentsRepository(pool);
  assert.equal(await repo.saveWebhookEvent('infinitepay', 'tx-1', { a: 1 }), true);
  assert.equal(await repo.saveWebhookEvent('infinitepay', 'tx-1', { a: 2 }), false);
  const { rows } = await pool.query('select payload from hub.webhook_events');
  assert.deepEqual(rows, [{ payload: { a: 1 } }]);
});

test('etapas do envio são gravadas e atualizadas', { skip }, async () => {
  const repo = createPgShippingRepository(pool);
  assert.equal(await repo.getShipment('259'), null);

  const shipment = {
    saleOrderId: '259',
    stage: 'carted' as const,
    melhorEnvioOrderId: 'me-1',
    carrierRule: 'jadlog',
    selectedQuote: { id: 3 },
    trackingCode: null,
    data: { cart: { id: 'me-1' } },
  };
  await repo.saveShipment(shipment);
  await repo.saveShipment({ ...shipment, stage: 'saved', trackingCode: 'AD1BR' });

  assert.deepEqual(await repo.getShipment('259'), { ...shipment, stage: 'saved', trackingCode: 'AD1BR' });
});

test('etapa inválida é recusada pelo banco', { skip }, async () => {
  await assert.rejects(
    pool.query("insert into hub.shipments (sale_order_id, stage, melhor_envio_order_id) values (1, 'xpto', 'a')"),
    /check/,
  );
});

test('token: guarda o do .env no banco e renova perto de expirar', { skip }, async () => {
  const now = Date.parse('2027-05-10T00:00:00Z');
  const requests: unknown[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ access_token: 'novo', refresh_token: 'ref2', expires_in: 2_592_000 }));
  }) as unknown as typeof fetch;

  const store = createMelhorEnvioTokenStore({
    db: pool,
    envToken: jwt(Date.parse('2027-05-22T00:00:00Z') / 1000),
    envRefreshToken: 'ref1',
    oauth: { baseUrl: 'https://me.test', email: 'ops@x.com', clientId: '1', clientSecret: 's', fetch: fetchFn },
    now: () => now,
  });

  assert.equal(await store.refreshIfNeeded(), 'renewed');
  assert.deepEqual(requests[0], { grant_type: 'refresh_token', refresh_token: 'ref1', client_id: '1', client_secret: 's' });
  assert.equal(await store.current(), 'novo');
  const { rows } = await pool.query('select refresh_token from hub.integration_tokens');
  assert.equal(rows[0].refresh_token, 'ref2');

  assert.equal(await store.refreshIfNeeded(), 'still_valid', 'o novo vale 30 dias');
});

test('token: sem client id/secret usa o do .env sem renovar', { skip }, async () => {
  const store = createMelhorEnvioTokenStore({ db: pool, envToken: 'tok', envRefreshToken: null, oauth: null });
  assert.equal(await store.refreshIfNeeded(), 'not_configured');
  assert.equal(await store.current(), 'tok');
});

test('transportadora do catálogo: grava por telefone, acha com outro formato e some ao limpar', { skip }, async () => {
  const choices = createPgCarrierChoices(pool);
  await choices.save('5538991886083', 'jadlog', 'user-1');
  assert.equal(await choices.find('+55 (38) 99188-6083'), 'jadlog');
  await choices.save('38991886083', 'correios', 'user-1');
  assert.equal(await choices.find('5538991886083'), 'correios');
  await choices.clear('(38) 99188-6083');
  assert.equal(await choices.find('5538991886083'), null);
});

test('transportadora do catálogo vencida não vale', { skip }, async () => {
  const choices = createPgCarrierChoices(pool);
  await choices.save('5538991886083', 'loggi', null);
  await pool.query("update hub.carrier_choices set expires_at = now() - interval '1 minute'");
  assert.equal(await choices.find('5538991886083'), null);
});

test('transportadora desconhecida é recusada pelo banco', { skip }, async () => {
  await assert.rejects(pool.query("insert into hub.carrier_choices (phone, carrier, expires_at) values ('38991886083', 'fedex', now())"));
});

test('envios: a migration já traz a regra atual e salvar troca o estado', { skip }, async () => {
  const store = createPgStateCarriers(pool);
  const items = await store.list();
  assert.equal(items.filter((item) => item.carrier === 'jadlog').length, 16);
  assert.equal(await store.carrierFor('SP'), 'loggi');

  await store.save([{ state: 'SP', carrier: 'correios' }], 'user-1');
  assert.equal(await store.carrierFor('SP'), 'correios');
  const { rows: [row] } = await pool.query("select updated_by from hub.state_carriers where state = 'SP'");
  assert.equal(row.updated_by, 'user-1');
  await store.save([{ state: 'SP', carrier: 'loggi' }], null);
});
