import assert from 'node:assert/strict';
import test from 'node:test';
import type { JobContext } from '../src/jobs/worker.js';
import { PermanentJobError } from '../src/jobs/worker.js';
import type { MelhorEnvioShippingClient } from '../src/melhor-envio/melhor-envio.client.js';
import { createLabelHandler, declaredProducts } from '../src/shipping/create-label.job.js';
import type { Shipment, ShippingContext, ShippingRepository } from '../src/shipping/shipping.repository.js';

const CONTEXT: ShippingContext = {
  sender: { name: 'Loja', phone: '(66) 99999-0000', document: '00.000.000/0001-00', address: 'Rua A', number: '1', district: 'Centro', city: 'Sinop', state_abbr: 'MT', postal_code: '78550-000' },
  client: { full_name: 'João da Silva', phone: '+55 (11) 98888-7777', email: null, cpf: '123.456.789-00' },
  delivery_address: { street: 'Rua B', number: '2', complement: 'Apto 3', neighborhood: 'Bela Vista', city: 'São Paulo', state: 'São Paulo', zip_code: '01310-100' },
  items: [{ product_id: 10, product_name: 'Produto X', quantity: 2, unit_price: 150 }],
  sale_order: { total_amount: 300 },
};

const QUOTES = [
  { id: 1, name: 'PAC', price: '20', company: { name: 'Correios' } },
  { id: 31, name: 'Loggi Express', price: '30', company: { name: 'Loggi' } },
];

function fakeRepo(initial: Shipment | null = null, context: ShippingContext | null = CONTEXT) {
  const state = { shipment: initial, saved: [] as unknown[], stages: [] as string[] };
  const repo: ShippingRepository = {
    context: async () => context,
    saveShippingResponse: async (...args) => (state.saved.push(args), { success: true }),
    existingMelhorEnvioOrder: async () => null,
    productCategories: async () => new Map([['10', 'Suplementos']]),
    getShipment: async () => state.shipment,
    saveShipment: async (shipment) => {
      state.shipment = shipment;
      state.stages.push(shipment.stage);
    },
  };
  return { repo, state };
}

function fakeMelhorEnvio({ generatedAfter = 1, status = 'pending', tracking = 'AD123BR' } = {}) {
  const calls: string[] = [];
  let polls = 0;
  let paid = status !== 'pending';
  const client: MelhorEnvioShippingClient = {
    calculate: async () => (calls.push('calculate'), QUOTES as never),
    addToCart: async () => (calls.push('addToCart'), { id: 'me-1' }),
    checkout: async () => (calls.push('checkout'), (paid = true), { purchase: { id: 'p1' } }),
    generate: async () => (calls.push('generate'), {}),
    getOrder: async () => {
      calls.push('getOrder');
      polls++;
      const generated = calls.includes('generate') && polls > generatedAfter;
      return { id: 'me-1', status: paid ? 'released' : 'pending', generated_at: generated ? '2026-10-28' : null, tracking: generated ? tracking : null };
    },
    tracking: async () => (calls.push('tracking'), {}),
  };
  return { client, calls };
}

function fakeQueue() {
  const enqueued: Array<{ kind: string; payload: Record<string, any>; dedupeKey?: string }> = [];
  const ctx = {
    job: {} as JobContext['job'],
    enqueue: async (kind: string, payload: Record<string, unknown>, options: { dedupeKey?: string } = {}) => {
      enqueued.push({ kind, payload, dedupeKey: options.dedupeKey });
      return '1';
    },
  } as JobContext;
  return { enqueued, ctx };
}

const handler = (repo: ShippingRepository, client: MelhorEnvioShippingClient) =>
  createLabelHandler({ repo, melhorEnvio: client, fallbackEmail: 'tecnico@loja.com', sleep: async () => {}, pollAttempts: 3 });

test('declara a categoria do produto com quantidade e valor reais', () => {
  const [product] = declaredProducts(CONTEXT, new Map([['10', 'Suplementos']]));
  assert.equal(product.name, 'Suplementos');
  assert.equal(product.quantity, 2);
  assert.equal(product.unitary_value, 150);
});

test('produto sem categoria é declarado como "Produto"', () => {
  assert.equal(declaredProducts(CONTEXT)[0].name, 'Produto');
});

test('sem preço no item, divide o total do pedido', () => {
  const [product] = declaredProducts({ ...CONTEXT, items: [{ name: 'Y', quantity: 4 }], sale_order: { total_amount: 100 } });
  assert.equal(product.unitary_value, 25);
});

test('caminho completo: cota, compra, gera, grava e manda a mensagem com rastreio', async () => {
  const { repo, state } = fakeRepo();
  const me = fakeMelhorEnvio();
  const { enqueued, ctx } = fakeQueue();

  const result = (await handler(repo, me.client)({ sale_order_id: '259' }, ctx)) as Record<string, unknown>;

  assert.deepEqual(state.stages, ['carted', 'purchased', 'generated', 'saved']);
  assert.equal(me.calls.filter((call) => call === 'checkout').length, 1);
  assert.equal(result.carrier_rule, 'loggi_express');
  assert.equal(result.tracking_code, 'AD123BR');
  assert.equal(state.saved.length, 1);
  assert.deepEqual(enqueued[0], {
    kind: 'broadcast.send',
    payload: {
      reason: 'pagamento_aprovado',
      body: { phone: '5511988887777', first_name: 'João', order_id: '259', track_id: 'AD123BR', transportadora: 'Loggi - Loggi express' },
    },
    dedupeKey: 'broadcast:pagamento_aprovado:259',
  });
});

test('transportadora escolhida na venda substitui a regra do estado', async () => {
  const { repo, state } = fakeRepo();
  const me = fakeMelhorEnvio();
  const { ctx } = fakeQueue();

  const result = (await handler(repo, me.client)({ sale_order_id: '259', carrier: 'correios' }, ctx)) as Record<string, unknown>;

  assert.equal(result.carrier_rule, 'correios_pac_fallback');
  assert.equal(state.stages[0], 'carted');
});

test('transportadora desconhecida é falha definitiva', async () => {
  const { repo } = fakeRepo();
  const me = fakeMelhorEnvio();
  const { ctx } = fakeQueue();

  await assert.rejects(handler(repo, me.client)({ sale_order_id: '259', carrier: 'fedex' }, ctx), PermanentJobError);
  assert.equal(me.calls.length, 0);
});

test('sem escolha na venda, usa a transportadora escolhida no catálogo e apaga a escolha', async () => {
  const { repo } = fakeRepo();
  const me = fakeMelhorEnvio();
  const { ctx } = fakeQueue();
  const calls: string[] = [];
  const carrierChoices = {
    find: async (phone: string) => (calls.push(`find:${phone}`), 'correios' as const),
    clear: async (phone: string) => void calls.push(`clear:${phone}`),
  };
  const run = createLabelHandler({ repo, melhorEnvio: me.client, fallbackEmail: 'x@y.z', sleep: async () => {}, pollAttempts: 3, carrierChoices });

  const result = (await run({ sale_order_id: '259' }, ctx)) as Record<string, unknown>;

  assert.equal(result.carrier_rule, 'correios_pac_fallback');
  assert.deepEqual(calls, ['find:5511988887777', 'clear:5511988887777']);
});

test('transportadora da venda manual tem prioridade sobre a do catálogo', async () => {
  const { repo } = fakeRepo();
  const me = fakeMelhorEnvio();
  const { ctx } = fakeQueue();
  const calls: string[] = [];
  const carrierChoices = {
    find: async () => (calls.push('find'), 'jadlog' as const),
    clear: async () => void calls.push('clear'),
  };
  const run = createLabelHandler({ repo, melhorEnvio: me.client, fallbackEmail: 'x@y.z', sleep: async () => {}, pollAttempts: 3, carrierChoices });

  const result = (await run({ sale_order_id: '259', carrier: 'correios' }, ctx)) as Record<string, unknown>;

  assert.equal(result.carrier_rule, 'correios_pac_fallback');
  assert.deepEqual(calls, []);
});

test('sem escolha nenhuma, usa a transportadora configurada para o estado (tela Envios)', async () => {
  const { repo } = fakeRepo();
  const me = fakeMelhorEnvio();
  const { ctx } = fakeQueue();
  const states: string[] = [];
  const run = createLabelHandler({
    repo, melhorEnvio: me.client, fallbackEmail: 'x@y.z', sleep: async () => {}, pollAttempts: 3,
    carrierForState: async (state) => (states.push(state), 'correios'),
  });

  const result = (await run({ sale_order_id: '259' }, ctx)) as Record<string, unknown>;

  assert.equal(result.carrier_rule, 'correios_pac_fallback');
  assert.deepEqual(states, ['SP']);
});

test('nova tentativa depois da compra não coloca no carrinho nem paga de novo', async () => {
  const { repo, state } = fakeRepo({
    saleOrderId: '259',
    stage: 'purchased',
    melhorEnvioOrderId: 'me-1',
    carrierRule: 'loggi_express',
    selectedQuote: QUOTES[1],
    trackingCode: null,
    data: {},
  });
  const me = fakeMelhorEnvio({ status: 'released' });
  await handler(repo, me.client)({ sale_order_id: '259' }, fakeQueue().ctx);

  assert.ok(!me.calls.includes('addToCart'));
  assert.ok(!me.calls.includes('checkout'));
  assert.ok(!me.calls.includes('calculate'));
  assert.equal(state.shipment?.stage, 'saved');
});

test('carrinho criado mas já pago no Melhor Envio: não paga de novo', async () => {
  const { repo } = fakeRepo({
    saleOrderId: '259', stage: 'carted', melhorEnvioOrderId: 'me-1', carrierRule: 'loggi_express', selectedQuote: QUOTES[1], trackingCode: null, data: {},
  });
  const me = fakeMelhorEnvio({ status: 'released' });
  await handler(repo, me.client)({ sale_order_id: '259' }, fakeQueue().ctx);
  assert.ok(!me.calls.includes('checkout'));
});

test('pedido já concluído não faz nada', async () => {
  const { repo } = fakeRepo({
    saleOrderId: '259', stage: 'saved', melhorEnvioOrderId: 'me-1', carrierRule: null, selectedQuote: null, trackingCode: 'AD1BR', data: {},
  });
  const me = fakeMelhorEnvio();
  assert.deepEqual(await handler(repo, me.client)({ sale_order_id: '259' }, fakeQueue().ctx), { already_done: true, tracking_code: 'AD1BR' });
  assert.equal(me.calls.length, 0);
});

test('etiqueta ainda gerando: falha para tentar depois, parada em "purchased"', async () => {
  const { repo, state } = fakeRepo();
  const me = fakeMelhorEnvio({ generatedAfter: 99 });
  await assert.rejects(handler(repo, me.client)({ sale_order_id: '259' }, fakeQueue().ctx), /ainda não gerada/);
  assert.equal(state.shipment?.stage, 'purchased');
});

test('sem transportadora possível: avisa sem rastreio e não tenta de novo', async () => {
  const { repo } = fakeRepo(null, { ...CONTEXT, delivery_address: { ...CONTEXT.delivery_address, state: 'MG' } });
  const me = fakeMelhorEnvio();
  const { enqueued, ctx } = fakeQueue();
  await assert.rejects(handler(repo, me.client)({ sale_order_id: '259' }, ctx), PermanentJobError);
  assert.equal(enqueued[0].payload.reason, 'pagamento_aprovado_sem_rastreio');
  assert.ok(!me.calls.includes('addToCart'));
});

test('etiqueta gerada sem rastreio manda a mensagem sem rastreio', async () => {
  const { repo } = fakeRepo();
  const me = fakeMelhorEnvio({ tracking: '' });
  const { enqueued, ctx } = fakeQueue();
  await handler(repo, me.client)({ sale_order_id: '259' }, ctx);
  assert.equal(enqueued[0].payload.reason, 'pagamento_aprovado_sem_rastreio');
  assert.deepEqual(enqueued[0].payload.body, { phone: '5511988887777', name: 'João', sale_order_id: '259' });
});

test('pedido sem endereço é falha definitiva', async () => {
  const { repo } = fakeRepo(null, { ...CONTEXT, delivery_address: undefined });
  await assert.rejects(handler(repo, fakeMelhorEnvio().client)({ sale_order_id: '259' }, fakeQueue().ctx), PermanentJobError);
});
