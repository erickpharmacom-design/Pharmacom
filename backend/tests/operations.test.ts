import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { createBroadcastSender } from '../src/broadcasts/broadcasts.js';
import type { Rpc } from '../src/db/rpc.js';
import type { RetryLabel } from '../src/shipping/retry-label.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN, SESSION } from './helpers.js';

function setup(result: unknown = [{ id: 1 }], error?: Error, broadcastError?: Error, retryLabel?: RetryLabel, carrierChoices?: { save: (...args: any[]) => Promise<void> }, stateCarriers?: any) {
  const sent: unknown[] = [];
  const broadcast = async (...args: unknown[]) => {
    sent.push(args);
    if (broadcastError) throw broadcastError;
  };
  const calls: Array<[string, Record<string, unknown>]> = [];
  const rpc = (async (fn: string, args: Record<string, unknown> = {}) => {
    calls.push([fn, args]);
    if (error) throw error;
    return result;
  }) as Rpc;
  const enqueued: unknown[] = [];
  const queue = { enqueue: async (...args: unknown[]) => (enqueued.push(args), '1') };
  const app = buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    operations: { rpc, queue: queue as never, metaCatalogId: 'cat-1', broadcast: broadcast as never, retryLabel, carrierChoices, stateCarriers },
  });
  return { app, calls, enqueued, sent };
}

const post = async (app: ReturnType<typeof setup>['app'], url: string, payload: unknown, headers = AUTH_HEADERS) =>
  (await app).inject({ method: 'POST', url: `/website${url}`, headers, payload: payload as object });

test('exige login', async () => {
  const { app, calls } = setup();
  const response = await post(app, '/catalog/send_client_product', { phone: '11988887777', products: [{ id: 1 }] }, HEADERS);
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 0);
});

const CART = {
  phone: '(66) 99999-1111',
  products: [{ id: '7' }, { id: 8, quantity: 2 }],
  include_insurance: true,
  include_discount: false,
};

for (const route of ['/catalog/send_client_product', '/catalog/send_manual_catalog']) {
  test(`${route} dispara enviar_carrinho na hora`, async () => {
    const { app, sent, enqueued } = setup();
    const response = await post(app, route, { ...CART, catalog_id: 'ignorado' });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(sent[0], [
      'enviar_carrinho',
      {
        phone: '(66) 99999-1111',
        catalog_id: 'cat-1',
        products: [{ id: '7' }, { id: '8', quantity: 2 }],
        include_insurance: true,
        include_discount: false,
        user_id: SESSION.user_id,
      },
    ]);
    assert.equal(enqueued.length, 0, 'disparo do painel não passa pela fila');
  });
}

test('ponte de catálogo envia à Hyperflow o contrato legado sem trocar produto ou destinatário', async () => {
  const outbound: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    outbound.push({ url, init });
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  const app = buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    operations: {
      rpc: (async () => null) as Rpc,
      queue: { enqueue: async () => '1' } as never,
      metaCatalogId: '955507900848313',
      broadcast: createBroadcastSender({
        baseUrl: 'https://hyperflow.test/api/dbplpR18g/broadcasts',
        clientId: 'cid',
        clientSecret: null,
        fetch: fetchFn,
      }),
    },
  });

  const response = await post(app, '/catalog/send_manual_catalog', {
    phone: '5538991886083',
    catalog_id: 'catálogo-enviado-pelo-navegador-não-é-confiável',
    products: [{ id: '197', quantity: 1 }],
    include_insurance: false,
    include_discount: false,
    user_id: 'usuário-enviado-pelo-navegador-não-é-confiável',
  });

  assert.equal(response.statusCode, 200);
  assert.equal(outbound[0].url, 'https://hyperflow.test/api/dbplpR18g/broadcasts/enviar_carrinho');
  assert.deepEqual(JSON.parse(String(outbound[0].init.body)), {
    user_phone: '5538991886083',
    catalog_id: '955507900848313',
    products: [{ id: '197', quantity: 1 }],
    include_insurance: false,
    include_discount: false,
    user_id: SESSION.user_id,
  });
});

test('falha da Hyperflow no disparo vira erro na tela', async () => {
  const { app } = setup(undefined, undefined, new Error('502'));
  const response = await post(app, '/catalog/send_manual_catalog', CART);
  assert.equal(response.statusCode, 502);
  assert.equal(response.json().success, false);
});

test('sem disparo configurado responde 503', async () => {
  const app = buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    operations: { rpc: (async () => null) as Rpc, queue: { enqueue: async () => '1' } as never, metaCatalogId: 'c', broadcast: null },
  });
  const response = await post(app, '/catalog/send_client_product', CART);
  assert.equal(response.statusCode, 503);
});

test('venda com frete exige vendedor e chave de idempotência', async () => {
  const { app, calls } = setup();
  const response = await post(app, '/orders/vendamanual_frete', { phone: '11988887777', products: [{ id: 1, quantity: 1 }] });
  assert.equal(response.statusCode, 400);
  assert.equal(calls.length, 0);
});

test('venda com frete: recusa do banco volta com a mensagem', async () => {
  const { app } = setup({ code: 'UNAUTHORIZED', message: 'Vendedor não encontrado ou inativo.' });
  const response = await post(app, '/orders/vendamanual_frete', {
    phone: '11988887777',
    client_id: 1,
    user_id: 'u-1',
    seller_id: 3,
    include_delivery: false,
    products: [{ id: 1, quantity: 1 }],
    idempotency_key: 'venda-1234',
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().message, 'Vendedor não encontrado ou inativo.');
});

const saleWithDelivery = {
  phone: '11988887777',
  client_id: 1,
  user_id: 'u-1',
  seller_id: 3,
  include_delivery: true,
  address: { zip_code: '01001000', street: 'Praça da Sé', number: '1', city: 'São Paulo', state: 'SP' },
  products: [{ id: 1, quantity: 1 }],
  idempotency_key: 'venda-1234',
};

test('venda com frete leva a transportadora escolhida para a etiqueta', async () => {
  const { app, enqueued } = setup([{ sale_order_id: 77, payment_id: 5 }]);
  const response = await post(app, '/orders/vendamanual_frete', { ...saleWithDelivery, carrier: 'correios' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(enqueued[0], [
    'shipping.create_label',
    { sale_order_id: '77', source: 'manual_sale', carrier: 'correios' },
    { dedupeKey: 'label:77', maxAttempts: 12 },
  ]);
});

test('venda com frete sem transportadora segue a regra do estado', async () => {
  const { app, enqueued } = setup([{ sale_order_id: 77, payment_id: 5 }]);
  await post(app, '/orders/vendamanual_frete', saleWithDelivery);
  assert.deepEqual((enqueued[0] as unknown[])[1], { sale_order_id: '77', source: 'manual_sale' });
});

test('venda com frete recusa transportadora desconhecida', async () => {
  const { app, calls } = setup([{ sale_order_id: 77 }]);
  const response = await post(app, '/orders/vendamanual_frete', { ...saleWithDelivery, carrier: 'fedex' });
  assert.equal(response.statusCode, 400);
  assert.equal(calls.length, 0);
});

test('reenviar etiqueta: devolve o motivo da falha anterior', async () => {
  const asked: string[] = [];
  const retryLabel: RetryLabel = async (id) => (asked.push(id), { status: 'requeued', lastError: 'Saldo insuficiente' });
  const { app } = setup(undefined, undefined, undefined, retryLabel);
  const response = await post(app, '/orders/retry_label', { sale_order_id: 259 });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().last_error, 'Saldo insuficiente');
  assert.deepEqual(asked, ['259']);
});

test('reenviar etiqueta de pedido não pago é recusado', async () => {
  const { app } = setup(undefined, undefined, undefined, async () => ({ status: 'not_paid' }));
  const response = await post(app, '/orders/retry_label', { sale_order_id: 259 });
  assert.equal(response.statusCode, 409);
});

test('reenviar etiqueta sem configuração responde 503', async () => {
  const { app } = setup();
  const response = await post(app, '/orders/retry_label', { sale_order_id: 259 });
  assert.equal(response.statusCode, 503);
});

const cart = { phone: '5538991886083', products: [{ id: 1 }] };

test('enviar catálogo com transportadora: guarda a escolha e dispara o carrinho', async () => {
  const saved: unknown[] = [];
  const { app, sent } = setup(undefined, undefined, undefined, undefined, { save: async (...args) => void saved.push(args) });
  const response = await post(app, '/catalog/send_client_product', { ...cart, carrier: 'jadlog' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(saved, [['5538991886083', 'jadlog', SESSION.user_id]]);
  assert.equal(sent.length, 1);
  assert.equal((sent[0] as any[])[1].carrier, undefined);
});

test('enviar catálogo sem transportadora não grava escolha', async () => {
  const saved: unknown[] = [];
  const { app, sent } = setup(undefined, undefined, undefined, undefined, { save: async (...args) => void saved.push(args) });
  await post(app, '/catalog/send_manual_catalog', cart);
  assert.equal(saved.length, 0);
  assert.equal(sent.length, 1);
});

test('enviar catálogo: se não der para guardar a transportadora, o carrinho não sai', async () => {
  const { app, sent } = setup(undefined, undefined, undefined, undefined, { save: async () => { throw new Error('banco fora'); } });
  const response = await post(app, '/catalog/send_client_product', { ...cart, carrier: 'loggi' });
  assert.equal(response.statusCode >= 500, true);
  assert.equal(sent.length, 0);
});

test('enviar catálogo recusa transportadora desconhecida', async () => {
  const { app, sent } = setup();
  const response = await post(app, '/catalog/send_client_product', { ...cart, carrier: 'fedex' });
  assert.equal(response.statusCode, 400);
  assert.equal(sent.length, 0);
});

test('envios: lista e salva a transportadora por estado', async () => {
  const saved: unknown[] = [];
  const stateCarriers = {
    list: async () => [{ state: 'SP', carrier: 'loggi' }],
    save: async (...args: unknown[]) => void saved.push(args),
  };
  const { app } = setup(undefined, undefined, undefined, undefined, undefined, stateCarriers);
  const listed = await post(app, '/shipping/get_state_carriers', {});
  assert.deepEqual(listed.json(), { success: true, items: [{ state: 'SP', carrier: 'loggi' }] });

  const response = await post(app, '/shipping/save_state_carriers', { items: [{ state: 'SP', carrier: 'correios' }] });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(saved, [[[{ state: 'SP', carrier: 'correios' }], SESSION.user_id]]);
});

test('envios: recusa estado ou transportadora inválidos', async () => {
  const stateCarriers = { list: async () => [], save: async () => {} };
  const { app } = setup(undefined, undefined, undefined, undefined, undefined, stateCarriers);
  assert.equal((await post(app, '/shipping/save_state_carriers', { items: [{ state: 'XX', carrier: 'jadlog' }] })).statusCode, 400);
  assert.equal((await post(app, '/shipping/save_state_carriers', { items: [{ state: 'SP', carrier: 'fedex' }] })).statusCode, 400);
  assert.equal((await post(app, '/shipping/save_state_carriers', { items: [] })).statusCode, 400);
});

// Formulário sem endereço: vale o endereço salvo no cadastro (o que a etiqueta lê).
const saleFromSavedAddress = { ...saleWithDelivery, address: { zip_code: '', street: '', number: '', city: '', state: '' } };
const SAVED_CLIENT = {
  id: 1,
  delivery_street: 'Avenida Vila Ema',
  delivery_number: '2468',
  delivery_city: 'São Paulo',
  delivery_state: 'SP',
  delivery_zip_code: '03282000',
};

function setupByFunction(results: Record<string, unknown>) {
  const calls: string[] = [];
  const rpc = (async (fn: string) => {
    calls.push(fn);
    return results[fn] ?? [{ sale_order_id: 77, payment_id: 5 }];
  }) as Rpc;
  const enqueued: unknown[] = [];
  const app = buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    operations: { rpc, queue: { enqueue: async (...args: unknown[]) => (enqueued.push(args), '1') } as never, metaCatalogId: 'cat-1', broadcast: (async () => {}) as never },
  });
  return { app, calls, enqueued };
}

test('venda com frete de cliente cadastrado usa o endereço salvo', async () => {
  const { app, calls, enqueued } = setupByFunction({ 'contacts.get_clients': [SAVED_CLIENT] });
  const response = await post(app, '/orders/vendamanual_frete', saleFromSavedAddress);
  assert.equal(response.statusCode, 200);
  assert.ok(calls.includes('orders.register_manual_sale1'));
  assert.equal(enqueued.length, 1);
});

test('venda com frete: endereço de entrega vazio cai no principal, campo a campo', async () => {
  const mainOnly = { id: 1, main_street: 'Rua A', main_number: '10', main_city: 'São Paulo', main_state: 'SP', main_zip_code: '01001000' };
  const { app } = setupByFunction({ 'contacts.get_clients': [mainOnly] });
  const response = await post(app, '/orders/vendamanual_frete', saleFromSavedAddress);
  assert.equal(response.statusCode, 200);
});

test('venda com frete sem endereço no formulário nem no cadastro é recusada sem gravar nada', async () => {
  const { app, calls } = setupByFunction({ 'contacts.get_clients': [{ id: 1, delivery_street: 'Rua A', delivery_city: 'São Paulo' }] });
  const response = await post(app, '/orders/vendamanual_frete', saleFromSavedAddress);
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().message, 'Informe o endereço completo para a entrega.');
  assert.deepEqual(calls, ['contacts.get_clients']);
});

test('venda com frete sem client_id acha o cadastro pelo telefone', async () => {
  const { app, calls } = setupByFunction({
    'contacts.get_client_address_by_phone': [{ client_id: 1 }],
    'contacts.get_clients': [SAVED_CLIENT],
  });
  const response = await post(app, '/orders/vendamanual_frete', { ...saleFromSavedAddress, client_id: null });
  assert.equal(response.statusCode, 200);
  assert.ok(calls.includes('orders.register_manual_sale1'));
});

test('venda com frete de cliente novo sem endereço é recusada', async () => {
  const { app, calls } = setupByFunction({ 'contacts.get_client_address_by_phone': [] });
  const response = await post(app, '/orders/vendamanual_frete', { ...saleFromSavedAddress, client_id: null, client_name: 'Novo' });
  assert.equal(response.statusCode, 400);
  assert.deepEqual(calls, ['contacts.get_client_address_by_phone']);
});
