import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import type { PartnerFunctionName, PartnersRepository } from '../src/partners/partners.repository.js';
import { AUTH_HEADERS, CLIENT_ID, HEADERS, makeDashboardRepo, makeRepo, ORIGIN } from './helpers.js';

function makePartnersRepo(results: Partial<Record<PartnerFunctionName, unknown>> = {}, fail?: Error) {
  const calls: Array<[PartnerFunctionName, Record<string, unknown>]> = [];
  const repo: PartnersRepository = {
    async call(name, args) {
      calls.push([name, args]);
      if (fail) throw fail;
      return name in results ? results[name] : { id: 1 };
    },
  };
  return { repo, calls };
}

async function appWith(partners = makePartnersRepo(), dashboard = makeDashboardRepo()) {
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: dashboard.repo,
    partnersRepo: partners.repo,
  });
  return { app, calls: partners.calls, dashboardCalls: dashboard.calls };
}

const post = (route: string, payload: unknown = {}, headers: Record<string, string> = AUTH_HEADERS) => ({
  method: 'POST' as const,
  url: `/website/contacts/${route}`,
  headers,
  payload: payload as object,
});

const ROUTES: Array<[string, PartnerFunctionName]> = [
  ['get_active_athletes', 'getActiveAthletes'],
  ['create_athlete', 'createAthlete'],
  ['update_athlete', 'updateAthlete'],
  ['delete_athlete', 'deleteAthlete'],
  ['create_partner_with_products', 'createPartnerWithProducts'],
  ['update_partner_with_products', 'updatePartnerWithProducts'],
  ['get_athlete_leads', 'getAthleteLeads'],
  ['create_athlete_lead', 'createAthleteLead'],
  ['update_athlete_lead', 'updateAthleteLead'],
  ['delete_athlete_lead', 'deleteAthleteLead'],
  ['get_partner_financial_summary', 'getPartnerFinancialSummary'],
  ['get_partner_payment_accounts', 'getPartnerPaymentAccounts'],
  ['get_partner_payment_history', 'getPartnerPaymentHistory'],
  ['get_partner_payment_products', 'getPartnerPaymentProducts'],
  ['create_partner_cash_payment', 'createPartnerCashPayment'],
  ['create_partner_product_payment', 'createPartnerProductPayment'],
];

for (const [route, fn] of ROUTES) {
  test(`${route} chama ${fn} e exige login`, async () => {
    const { app, calls } = await appWith();
    assert.equal((await app.inject(post(route, {}, HEADERS))).statusCode, 401);
    assert.deepEqual(calls, []);
    const res = await app.inject(post(route, { p_partner_id: '1' }));
    assert.equal(res.statusCode, 200);
    assert.equal(calls[0][0], fn);
    await app.close();
  });
}

test('listas voltam como array', async () => {
  const partners = makePartnersRepo({ getActiveAthletes: [{ id: 1, name: 'Bruno' }] });
  const { app } = await appWith(partners);
  assert.deepEqual((await app.inject(post('get_active_athletes'))).json(), [{ id: 1, name: 'Bruno' }]);
  await app.close();
});

test('mutações de linha respondem com success e payload', async () => {
  const partners = makePartnersRepo({ createAthleteLead: { id: 7, phone: '5511999990000' } });
  const { app, calls } = await appWith(partners);
  const res = await app.inject(post('create_athlete_lead', { p_athlete_id: '3', p_phone: '5511999990000' }));
  assert.deepEqual(res.json(), {
    success: true,
    message: 'Lead cadastrado com sucesso.',
    payload: [{ id: 7, phone: '5511999990000' }],
  });
  assert.deepEqual(calls[0], ['createAthleteLead', { p_athlete_id: '3', p_phone: '5511999990000' }]);
  await app.close();
});

test('delete_athlete aceita athlete_id sem prefixo (como o front envia)', async () => {
  const { app, calls } = await appWith();
  await app.inject(post('delete_athlete', { athlete_id: '12' }));
  assert.deepEqual(calls[0], ['deleteAthlete', { p_athlete_id: '12' }]);
  await app.close();
});

test('resultado jsonb de sucesso volta com success, campos e payload', async () => {
  const result = { success: true, partner_id: 5, agreement_id: 9, payment_id: 2 };
  const partners = makePartnersRepo({ createPartnerWithProducts: result });
  const { app } = await appWith(partners);
  const res = await app.inject(post('create_partner_with_products', { p_name: 'Bruno', p_items: [] }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ...result, payload: [result] });
  await app.close();
});

test('recusa de regra (success:false + reason) é repassada para o front montar a mensagem', async () => {
  const result = { success: false, reason: 'insufficient_stock' };
  const partners = makePartnersRepo({ createPartnerProductPayment: result });
  const { app } = await appWith(partners);
  const res = await app.inject(post('create_partner_product_payment', { p_items: '[]' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ...result, payload: [result] });
  await app.close();
});

test('leituras jsonb (resumo e histórico) voltam como vieram', async () => {
  const summary = { success: true, partner: { id: 1 }, agreements: [] };
  const partners = makePartnersRepo({ getPartnerFinancialSummary: summary });
  const { app } = await appWith(partners);
  assert.deepEqual((await app.inject(post('get_partner_financial_summary', { p_partner_id: '1' }))).json(), summary);
  await app.close();
});

test('mudar parceiro ou lead limpa o desempenho de parceiros da tela Início', async () => {
  const dashboard = makeDashboardRepo();
  const { app } = await appWith(makePartnersRepo(), dashboard);
  const performance = { method: 'POST' as const, url: '/website/contacts/get_athletes_performance', headers: AUTH_HEADERS, payload: {} };
  await app.inject(performance);
  await app.inject(post('update_partner_with_products', { p_partner_id: '1' }));
  await app.inject(performance);
  await app.inject(post('create_athlete_lead', { p_athlete_id: '1', p_phone: '1' }));
  await app.inject(performance);
  assert.equal(dashboard.calls.filter(([name]) => name === 'athletesPerformance').length, 3);
  await app.close();
});

test('recusa de regra não limpa o cache', async () => {
  const dashboard = makeDashboardRepo();
  const partners = makePartnersRepo({ updatePartnerWithProducts: { success: false, reason: 'partner_not_found' } });
  const { app } = await appWith(partners, dashboard);
  const performance = { method: 'POST' as const, url: '/website/contacts/get_athletes_performance', headers: AUTH_HEADERS, payload: {} };
  await app.inject(performance);
  await app.inject(post('update_partner_with_products', { p_partner_id: '1' }));
  await app.inject(performance);
  assert.equal(dashboard.calls.filter(([name]) => name === 'athletesPerformance').length, 1);
  await app.close();
});

test('erros do banco viram mensagens legíveis', async () => {
  const cases: Array<[Error, number]> = [
    [Object.assign(new Error('invalid input syntax for type bigint: "abc"'), { code: '22P02' }), 400],
    [Object.assign(new Error('Parceiro não encontrado'), { code: 'P0001' }), 400],
  ];
  for (const [error, status] of cases) {
    const { app } = await appWith(makePartnersRepo({}, error));
    const res = await app.inject(post('update_athlete', { p_athlete_id: 'abc' }));
    assert.equal(res.statusCode, status);
    assert.equal(res.json().success, false);
    assert.doesNotMatch(res.json().message, /bigint|syntax/);
    await app.close();
  }
});

test('corpo que não é objeto responde 400', async () => {
  const { app, calls } = await appWith();
  const res = await app.inject({ ...post('create_athlete'), payload: '["x"]' });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(calls, []);
  await app.close();
});

test('p_user_id vem da sessão, não do navegador', async () => {
  const { app, calls } = await appWith();
  await app.inject(post('create_partner_cash_payment', { p_agreement_id: '1', p_partner_id: '2', p_account_id: '3', p_amount: '10.00', p_user_id: 'outro-usuario' }));
  await app.inject(post('create_partner_with_products', { p_name: 'X' }));
  assert.equal(calls[0][1].p_user_id, 'user-1');
  assert.equal(calls[1][1].p_user_id, 'user-1');
  await app.close();
});

test('rotas sem p_user_id na assinatura não recebem o campo', async () => {
  const { app, calls } = await appWith();
  await app.inject(post('create_athlete_lead', { p_athlete_id: '1', p_phone: '1' }));
  assert.equal('p_user_id' in calls[0][1], false);
  await app.close();
});

test('campo obrigatório faltando (42883) responde 400', async () => {
  const error = Object.assign(new Error('function contacts.delete_athlete() does not exist'), { code: '42883' });
  const { app } = await appWith(makePartnersRepo({}, error));
  const res = await app.inject(post('delete_athlete', {}));
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.json(), { success: false, message: 'Dados incompletos. Preencha todos os campos obrigatórios.' });
  await app.close();
});

test('gravações que movimentam estoque limpam a listagem de produtos', async () => {
  for (const [route, expected] of [
    ['create_partner_product_payment', 2],
    ['create_partner_with_products', 2],
    ['update_partner_with_products', 2],
    ['create_partner_cash_payment', 1],
  ] as const) {
    let listCalls = 0;
    const app = await buildApp({
      config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
      repo: makeRepo(),
      dashboardRepo: makeDashboardRepo().repo,
      partnersRepo: makePartnersRepo({ [ROUTES.find(([r]) => r === route)![1]]: { success: true } }).repo,
      catalogRepo: { listProducts: async () => { listCalls += 1; return []; } } as never,
    });
    const list = { method: 'POST' as const, url: '/website/catalog/list_products', headers: AUTH_HEADERS, payload: {} };
    await app.inject(list);
    await app.inject(post(route, {}));
    await app.inject(list);
    assert.equal(listCalls, expected, route);
    await app.close();
  }
});
