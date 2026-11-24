import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgCrmRepository } from '../../src/crm/crm.repository.js';
import { resolveAudience } from '../../src/crm/segments.js';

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

// Tudo numa transação desfeita no fim: o banco de teste volta como estava.
const inRollback = async (run: (db: pg.PoolClient) => Promise<void>) => {
  const db = await pool.connect();
  try {
    await db.query('begin');
    await run(db);
  } finally {
    await db.query('rollback');
    db.release();
  }
};

const seed = async (db: pg.PoolClient) => {
  await db.query('delete from crm.campaign_recipients; delete from crm.campaigns; delete from crm.client_segments; delete from crm.segment_runs');
  await db.query('delete from crm.client_consent_events; delete from crm.client_consents');
  // Base isolada: o teste só enxerga os clientes e vendas que cria aqui.
  await db.query('truncate contacts.athlete_sale_attributions, orders.abacatepay_payments cascade');

  const one = async (sql: string, params: unknown[] = []) => Number((await db.query<{ id: string }>(sql, params)).rows[0].id);
  const type = await one(`insert into contacts.contact_types (name) values ('Teste CRM') returning id`);
  const product = await one(`insert into catalog.products (code, name, cost_price, sale_price) values ('CRM-1', 'Produto CRM', 40, 100) returning id`);
  const product2 = await one(`insert into catalog.products (code, name, cost_price, sale_price) values ('CRM-2', 'Produto CRM 2', 10, 50) returning id`);
  const client = (name: string, phone: string | null) =>
    one(`insert into contacts.clients (contact_type_id, full_name, phone, created_at) values ($1, $2, $3, '2026-01-01') returning id`, [type, name, phone]);
  const sale = async (clientId: number, paidAt: string, amount: number, { productId = product, qty = 1, status = 'paid' } = {}) => {
    const id = await one(
      `insert into orders.sale_orders (client_id, status, total_amount, created_at) values ($1, $2, $3, $4) returning id`,
      [clientId, status, amount, paidAt],
    );
    await db.query(
      `insert into orders.sale_order_items (sale_order_id, product_id, quantity, unit_price, total_amount) values ($1, $2, $3, $4, $5)`,
      [id, productId, qty, amount / qty, amount],
    );
    await db.query(
      `insert into orders.abacatepay_payments (sale_order_id, external_id, payment_method, payment_status, paid_at, processed_at)
       values ($1, $2, 'PIX', 'paid', $3, $3)`,
      [id, `crm-${id}`, paidAt],
    );
    return id;
  };

  // Ana: maior valor e mais pedidos. Bia: 2 pedidos menores. Caio: 1 pedido grande.
  // Davi: 1 pedido pequeno. Eva: só pedido cancelado (sem compra). Fábio: sem nenhum pedido.
  const ana = await client('Ana Ouro', '11911110001');
  const bia = await client('Bia Prata', '11911110002');
  const caio = await client('Caio', '11911110003');
  const davi = await client('Davi', '11911110004');
  const eva = await client('Eva Cancelada', '11911110005');
  const fabio = await client('Fábio Sem Compra', null);
  await sale(ana, '2026-09-01T15:00:00Z', 1000);
  await sale(ana, '2026-10-01T15:00:00Z', 1000, { productId: product2, qty: 4 });
  await sale(ana, '2026-11-01T15:00:00Z', 1000);
  await sale(bia, '2026-10-05T15:00:00Z', 200);
  await sale(bia, '2026-11-05T15:00:00Z', 200);
  await sale(caio, '2026-11-10T15:00:00Z', 900);
  await sale(davi, '2026-10-20T15:00:00Z', 100);
  await sale(eva, '2026-11-11T15:00:00Z', 500, { status: 'cancelled' });
  return { ana, bia, caio, davi, eva, fabio };
};

test('segmentação: score 50/50, desempate, tercis, sem compra fora e histórico sem duplicar', { skip }, async () => {
  await inRollback(async (db) => {
    const ids = await seed(db);
    const repo = createPgCrmRepository(db);

    // Em 30/10: Ana (2 pedidos, 2000), Bia (1, 200), Davi (1, 100). Caio ainda não comprou.
    const october = await repo.computeSegments('2026-10-30', 'manual', null);
    assert.deepEqual([october.clients, october.gold, october.silver, october.bronze], [3, 1, 1, 1]);

    const first = await repo.computeSegments('2026-11-24', 'schedule', null);
    assert.deepEqual([first.clients, first.gold, first.silver, first.bronze, first.replaced], [4, 2, 1, 1, 0]);
    // Eva só tem pedido cancelado e Fábio nenhum: ficam de fora dos tercis.
    assert.ok(first.without_purchase >= 2);

    const { rows } = await db.query<{ client_id: string; segment: string; score: string; position: number; orders: number; revenue: string; previous_segment: string | null; movement: string; percentile_value: string; percentile_frequency: string; units: string; distinct_products: number }>(
      `select * from crm.client_segments where reference_date = '2026-11-24' order by position`,
    );
    // Ana: pv 1, pf 1 → 1. Bia: pv 1/3, pf 2/3 → 0,5. Caio: pv 2/3, pf 0 → 0,333. Davi: 0.
    assert.deepEqual(rows.map((row) => [Number(row.client_id), row.segment, Number(row.score)]), [
      [ids.ana, 'gold', 1],
      [ids.bia, 'gold', 0.5],
      [ids.caio, 'silver', 0.333333],
      [ids.davi, 'bronze', 0],
    ]);
    assert.deepEqual([Number(rows[0].revenue), rows[0].orders, Number(rows[0].units), rows[0].distinct_products], [3000, 3, 6, 2]);
    // Histórico: Bia subiu de Prata para Ouro; Caio é novo; Davi manteve.
    assert.deepEqual(rows.map((row) => [row.previous_segment, row.movement]), [
      ['gold', 'kept'],
      ['silver', 'up'],
      [null, 'new'],
      ['bronze', 'kept'],
    ]);

    // Reprocessar a mesma data substitui, sem duplicar; a execução fica no log.
    const again = await repo.computeSegments('2026-11-24', 'manual', null);
    assert.equal(again.replaced, 4);
    const { rows: count } = await db.query<{ n: string }>(`select count(*) as n from crm.client_segments where reference_date = '2026-11-24'`);
    assert.equal(Number(count[0].n), 4);
    assert.equal((await repo.listRuns(10)).length, 3);
    assert.deepEqual(await repo.snapshotDates(), ['2026-11-24', '2026-10-30']);
    // Reprocessar outubro depois não muda o snapshot de novembro.
    await repo.computeSegments('2026-10-30', 'manual', null);
    assert.equal(Number((await db.query(`select count(*) as n from crm.client_segments where reference_date = '2026-11-24'`)).rows[0].n), 4);

    // Painel do período inteiro: soma dos segmentos = vendas pagas (sem o cancelado).
    const summary = await repo.summary({ referenceDate: null, startDate: '1900-01-01', endDate: '2026-11-24' });
    assert.equal(summary.reference_date, '2026-11-24');
    const total = summary.rows.reduce((acc, row) => acc + row.revenue, 0);
    assert.equal(total, summary.reconciliation.revenue);
    assert.equal(summary.reconciliation.revenue, 4400);
    assert.equal(summary.reconciliation.orders, 7);
    assert.equal(summary.total_distinct_products, 2);
    const gold = summary.rows.find((row) => row.segment === 'gold')!;
    assert.deepEqual([gold.clients, gold.orders, gold.revenue], [2, 5, 3400]);

    // Matriz entre outubro e novembro.
    const transitions = await repo.transitions({ fromDate: '2026-10-30', toDate: '2026-11-24' });
    const cell = (from: string, to: string) => transitions.find((row) => row.from === from && row.to === to);
    assert.equal(cell('silver', 'gold')?.clients, 1);
    assert.equal(cell('none', 'silver')?.clients, 1);
    assert.equal(cell('none', 'silver')?.revenue, 900);

    const history = await repo.history({ startDate: '2026-10-01', endDate: '2026-11-30', granularity: 'month' });
    assert.deepEqual([...new Set(history.map((point) => point.reference_date))], ['2026-10-30', '2026-11-24']);
  });
});

test('lista, consentimento, opt-out pelo telefone e campanha do rascunho ao envio', { skip }, async () => {
  await inRollback(async (db) => {
    const ids = await seed(db);
    const repo = createPgCrmRepository(db);
    await repo.computeSegments('2026-11-24', 'manual', null);
    const { rows: users } = await db.query<{ id: string }>(`insert into sessions_hub.users (email, password_hash) values ('crm@teste.local', 'x') returning id`);
    const user = users[0].id;

    const list = await repo.listClients({ filters: { segments: ['gold'] }, sort: 'revenue', direction: 'desc', limit: 10, offset: 0 });
    assert.deepEqual(list.rows.map((row) => row.client_id), [ids.ana, ids.bia]);
    assert.equal(list.total, 2);
    const none = await repo.listClients({ filters: { segments: ['none'], search: 'Fábio' }, sort: 'name', direction: 'asc', limit: 10, offset: 0 });
    assert.deepEqual(none.rows.map((row) => [row.client_id, row.segment]), [[ids.fabio, 'none']]);
    const recent = await repo.listClients({ filters: { purchased_from: '2026-11-08', purchased_to: '2026-11-30' }, sort: 'name', direction: 'asc', limit: 10, offset: 0 });
    assert.deepEqual(recent.rows.map((row) => row.client_id), [ids.caio]);
    const byPhone = await repo.listClients({ filters: { search: '1110003' }, sort: 'name', direction: 'asc', limit: 10, offset: 0 });
    assert.deepEqual(byPhone.rows.map((row) => row.client_id), [ids.caio]);

    // Consentimento: Ana e Bia aceitaram; Bia depois pediu para sair pelo WhatsApp (com DDI).
    assert.equal(await repo.saveConsent({ clientId: ids.ana, status: 'opt_in', source: 'manual', note: null, userId: user }), true);
    await repo.saveConsent({ clientId: ids.bia, status: 'opt_in', source: 'manual', note: null, userId: user });
    assert.equal(await repo.optOutByPhone('5511911110002', 'WhatsApp: SAIR'), 1);
    const timeline = await repo.clientTimeline(ids.bia);
    assert.deepEqual(timeline.consents.map((event) => event.whatsapp_marketing), ['opt_out', 'opt_in']);
    assert.equal(timeline.snapshots[0].segment, 'gold');

    // Campanha para o Ouro exigindo opt-in: só a Ana recebe.
    const { reference_date: referenceDate, candidates } = await repo.audienceCandidates({ segments: ['gold'] });
    const recipients = resolveAudience(candidates, { requireOptIn: true, recentlyMessaged: await repo.recentlyMessaged(7), variables: ['first_name'] });
    assert.deepEqual(recipients.map((recipient) => [recipient.client_id, recipient.status, recipient.skip_reason]), [
      [ids.ana, 'eligible', null],
      [ids.bia, 'skipped', 'opt_out'],
    ]);
    const campaignId = await repo.createCampaign(
      {
        name: 'Ouro novembro', objective: 'promotion', category: 'marketing', template_name: 'campanha_ouro', template_language: 'pt_BR',
        template_variables: ['first_name'], filters: { segments: ['gold'], reference_date: referenceDate }, reference_date: referenceDate!,
        require_opt_in: true, cooldown_days: 7, notes: null,
      },
      recipients,
      user,
    );
    let campaign = (await repo.getCampaign(campaignId))!;
    assert.equal(campaign.status, 'draft');
    assert.deepEqual([campaign.counts.eligible, campaign.counts.skipped], [1, 1]);
    assert.deepEqual((await repo.campaignRecipients(campaignId, 'eligible', 10))[0].variables, ['Ana']);

    // Não envia sem aprovar; aprovada, enfileira e vira "enviando".
    assert.equal(await repo.launchCampaign(campaignId, user), null);
    assert.equal(await repo.approveCampaign(campaignId, user), true);
    assert.equal(await repo.approveCampaign(campaignId, user), false);
    // Ana pediu para sair entre a aprovação e o envio: sai na hora do envio.
    await repo.optOutByPhone('11911110001', null);
    assert.deepEqual(await repo.launchCampaign(campaignId, user), []);
    await repo.finishCampaignIfDone(campaignId);
    campaign = (await repo.getCampaign(campaignId))!;
    assert.equal(campaign.status, 'done');
    assert.equal(campaign.counts.skipped, 2);

    // Outra campanha: Caio com opt-in recebe; depois de enviado, entra no intervalo mínimo.
    await repo.saveConsent({ clientId: ids.caio, status: 'opt_in', source: 'manual', note: null, userId: user });
    const second = await repo.audienceCandidates({ segments: ['silver'] });
    const secondRecipients = resolveAudience(second.candidates, { requireOptIn: true, recentlyMessaged: new Set(), variables: [] });
    const secondId = await repo.createCampaign(
      {
        name: 'Prata', objective: 'reactivation', category: 'marketing', template_name: 'campanha_prata', template_language: 'pt_BR',
        template_variables: [], filters: { segments: ['silver'] }, reference_date: second.reference_date!, require_opt_in: true, cooldown_days: 7, notes: null,
      },
      secondRecipients,
      user,
    );
    await repo.approveCampaign(secondId, user);
    const queued = (await repo.launchCampaign(secondId, user))!;
    assert.equal(queued.length, 1);
    const forSend = (await repo.recipientForSend(queued[0]))!;
    assert.deepEqual([forSend.status, forSend.campaign_status, forSend.phone], ['queued', 'sending', '11911110003']);
    await repo.markRecipient(queued[0], 'sent', {});
    await repo.finishCampaignIfDone(secondId);
    assert.equal((await repo.getCampaign(secondId))!.status, 'done');
    assert.ok((await repo.recentlyMessaged(7)).has(ids.caio));
    // Uma campanha terminada não pode ser cancelada.
    assert.equal(await repo.cancelCampaign(secondId, user), false);

    const { rows: audit } = await db.query<{ action: string; entity: string }>(`select action, entity from hub.audit_log where area = 'crm' order by id`);
    assert.ok(audit.some((row) => row.entity === 'crm_campaign' && row.action === 'create'));
  });
});
