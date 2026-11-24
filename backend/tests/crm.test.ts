import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { ROUTE_REQUIREMENTS } from '../src/access/areas.js';
import { InvalidBroadcastError } from '../src/broadcasts/broadcasts.js';
import { createCampaignSendHandler, CRM_CAMPAIGN_SEND_JOB } from '../src/crm/crm.jobs.js';
import { clientWhere, type CrmRepository, type RecipientForSend } from '../src/crm/crm.repository.js';
import {
  buildSegmentSummary,
  buildTransitionMatrix,
  channelEligibility,
  insideContactWindow,
  movementBetween,
  nextContactWindowStart,
  resolveAudience,
  segmentForPosition,
  type AudienceCandidate,
  type Segment,
} from '../src/crm/segments.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

// ── Regra ────────────────────────────────────────────────────────────────────

const tertiles = (total: number) => {
  const counts: Record<Segment, number> = { gold: 0, silver: 0, bronze: 0 };
  for (let position = 1; position <= total; position += 1) counts[segmentForPosition(position, total)] += 1;
  return counts;
};

test('tercis por posição: base de referência de 1.436 clientes dá 479/479/478', () => {
  assert.deepEqual(tertiles(1436), { gold: 479, silver: 479, bronze: 478 });
  assert.deepEqual(tertiles(342), { gold: 114, silver: 114, bronze: 114 });
  assert.deepEqual(tertiles(1), { gold: 1, silver: 0, bronze: 0 });
  assert.deepEqual(tertiles(2), { gold: 1, silver: 1, bronze: 0 });
  assert.deepEqual(tertiles(4), { gold: 2, silver: 1, bronze: 1 });
});

test('movimentação: novo, promovido, rebaixado e mantido', () => {
  assert.equal(movementBetween(null, 'bronze'), 'new');
  assert.equal(movementBetween('bronze', 'gold'), 'up');
  assert.equal(movementBetween('gold', 'silver'), 'down');
  assert.equal(movementBetween('silver', 'silver'), 'kept');
});

test('painel: indicadores derivados, shares somando 100% e segmento que falta zerado', () => {
  const summary = buildSegmentSummary(
    [
      { segment: 'gold', clients: 2, buyers: 2, revenue: 3000, profit: 1200, orders: 6, units: 12, distinct_products: 5 },
      { segment: 'bronze', clients: 3, buyers: 1, revenue: 1000, profit: 200, orders: 2, units: 3, distinct_products: 2 },
      { segment: 'none', clients: 5, buyers: 0, revenue: 0, profit: 0, orders: 0, units: 0, distinct_products: 0 },
    ],
    6,
  );
  assert.deepEqual(summary.segments.map((row) => row.segment), ['gold', 'silver', 'bronze', 'none']);
  const gold = summary.segments[0];
  assert.equal(gold.margin_pct, 40);
  assert.equal(gold.avg_ticket, 500);
  assert.equal(gold.avg_price, 250);
  assert.equal(gold.share_revenue_pct, 75);
  assert.equal(gold.share_orders_pct, 75);
  assert.equal(summary.segments[1].clients, 0);
  assert.equal(summary.segments[1].avg_ticket, null);
  assert.equal(summary.totals.revenue, 4000);
  assert.equal(summary.totals.distinct_products, 6);
  const shares = summary.segments.reduce((acc, row) => acc + (row.share_revenue_pct ?? 0), 0);
  assert.equal(shares, 100);
});

test('matriz: 16 células, grupos de promovidos, rebaixados, mantidos e novos', () => {
  const matrix = buildTransitionMatrix([
    { from: 'bronze', to: 'gold', clients: 2, revenue: 500, profit: 100 },
    { from: 'gold', to: 'silver', clients: 1, revenue: 50, profit: 10 },
    { from: 'gold', to: 'gold', clients: 4, revenue: 900, profit: 300 },
    { from: 'none', to: 'bronze', clients: 3, revenue: 300, profit: 60 },
  ]);
  assert.equal(matrix.cells.length, 16);
  assert.deepEqual([matrix.upgrades, matrix.downgrades, matrix.kept, matrix.entered], [2, 1, 4, 3]);
  assert.deepEqual(matrix.groups.find((group) => group.group === 'up'), { group: 'up', clients: 2, revenue: 500, profit: 100 });
});

test('público: opt-out vence tudo, telefone repetido recebe uma vez, sem opt-in fica de fora', () => {
  const candidate = (overrides: Partial<AudienceCandidate>): AudienceCandidate => ({
    client_id: 1,
    name: 'Claudia Teixeira',
    phone: '(11) 99910-5888',
    segment: 'gold',
    consent: 'opt_in',
    is_active: true,
    ...overrides,
  });
  const recipients = resolveAudience(
    [
      candidate({ client_id: 1 }),
      candidate({ client_id: 2, phone: '11 99910-5888' }),
      candidate({ client_id: 3, consent: 'opt_out', phone: '1' }),
      candidate({ client_id: 4, phone: '123' }),
      candidate({ client_id: 5, phone: '11988887777', consent: 'unknown' }),
      candidate({ client_id: 6, phone: '11977776666' }),
      candidate({ client_id: 7, phone: '11966665555', is_active: false }),
    ],
    { requireOptIn: true, recentlyMessaged: new Set([6]), variables: ['first_name', 'segment'] },
  );
  assert.deepEqual(
    recipients.map((recipient) => [recipient.client_id, recipient.status, recipient.skip_reason]),
    [
      [1, 'eligible', null],
      [2, 'skipped', 'duplicate_phone'],
      [3, 'skipped', 'opt_out'],
      [4, 'skipped', 'invalid_phone'],
      [5, 'skipped', 'no_opt_in'],
      [6, 'skipped', 'cooldown'],
      [7, 'skipped', 'inactive'],
    ],
  );
  assert.deepEqual(recipients[0].variables, ['Claudia', 'Ouro']);
  // Sem exigir opt-in, quem não tem registro pode receber; opt-out nunca.
  const loose = resolveAudience([candidate({ client_id: 5, consent: 'unknown' }), candidate({ client_id: 3, consent: 'opt_out', phone: '11955554444' })], {
    requireOptIn: false,
    recentlyMessaged: new Set(),
    variables: [],
  });
  assert.deepEqual(loose.map((recipient) => recipient.status), ['eligible', 'skipped']);
});

test('elegibilidade de canal na lista', () => {
  assert.equal(channelEligibility('5511999105888', 'opt_in'), 'eligible');
  assert.equal(channelEligibility('5511999105888', 'unknown'), 'no_opt_in');
  assert.equal(channelEligibility('5511999105888', 'opt_out'), 'opt_out');
  assert.equal(channelEligibility('123', 'opt_in'), 'invalid_phone');
});

test('janela de contato: segunda a sábado, 9h às 20h de São Paulo', () => {
  assert.equal(insideContactWindow(new Date('2026-11-24T13:00:00Z')), true); // terça 10h
  assert.equal(insideContactWindow(new Date('2026-11-24T23:30:00Z')), false); // terça 20h30
  assert.equal(insideContactWindow(new Date('2026-11-29T15:00:00Z')), false); // domingo 12h
  // Domingo → segunda 9h; terça 21h → quarta 9h.
  assert.equal(nextContactWindowStart(new Date('2026-11-29T15:00:00Z')).toISOString(), '2026-11-30T12:00:00.000Z');
  assert.equal(nextContactWindowStart(new Date('2026-11-25T00:00:00Z')).toISOString(), '2026-11-25T12:00:00.000Z');
});

test('filtros viram parâmetros; "sem classificação anterior" não pega quem não tem compra', () => {
  const params: unknown[] = ['2026-11-24'];
  const where = clientWhere({ segments: ['gold'], previous_segments: ['none', 'bronze'], search: "O'Brien", min_revenue: 100, only_contactable: true }, params);
  assert.match(where, /segment = any\(\$2::text\[\]\)/);
  assert.match(where, /previous_segment = any\(\$3::text\[\]\) or \(previous_segment is null and segment <> 'none'\)/);
  assert.match(where, /name ilike \$4/);
  assert.deepEqual(params, ['2026-11-24', ['gold'], ['bronze'], "%O'Brien%", 100]);
  assert.ok(!where.includes("O'Brien"));
});

// ── Rotas ────────────────────────────────────────────────────────────────────

function makeCrmRepo(overrides: Partial<CrmRepository> = {}) {
  const calls: Array<[string, unknown[]]> = [];
  const track =
    <T>(name: string, result: T) =>
    async (...args: unknown[]) => {
      calls.push([name, args]);
      return result;
    };
  const repo: CrmRepository = {
    computeSegments: track('computeSegments', { run_id: 1, reference_date: '2026-11-24', clients: 3, gold: 1, silver: 1, bronze: 1, without_purchase: 0, replaced: 0 }),
    listRuns: track('listRuns', []),
    snapshotDates: track('snapshotDates', ['2026-11-24', '2026-11-23']),
    summary: track('summary', {
      reference_date: '2026-11-24',
      rows: [
        { segment: 'gold' as const, clients: 1, buyers: 1, revenue: 300, profit: 100, orders: 3, units: 3, distinct_products: 2 },
        { segment: 'silver' as const, clients: 1, buyers: 1, revenue: 100, profit: 30, orders: 1, units: 1, distinct_products: 1 },
      ],
      total_distinct_products: 2,
      reconciliation: { revenue: 400, orders: 4 },
    }),
    history: track('history', []),
    transitions: track('transitions', []),
    listClients: track('listClients', {
      rows: [
        {
          client_id: 381, name: 'Claudia Teixeira', phone: '5511999105888', email: null, is_active: true, segment: 'gold' as const,
          previous_segment: null, movement: 'new' as const, score: 0.9, position: 1, base_size: 3, revenue: 8647, orders: 3, profit: 2000,
          first_purchase: '2026-10-22', last_purchase: '2026-11-10', days_since_last: 14, consent: 'unknown' as const, consent_updated_at: null,
        },
      ],
      total: 1,
      reference_date: '2026-11-24',
    }),
    clientTimeline: track('clientTimeline', { client: null, snapshots: [], consents: [], messages: [] }),
    saveConsent: track('saveConsent', true),
    optOutByPhone: track('optOutByPhone', 1),
    audienceCandidates: track('audienceCandidates', {
      reference_date: '2026-11-24',
      candidates: [{ client_id: 381, name: 'Claudia Teixeira', phone: '5511999105888', segment: 'gold' as const, consent: 'opt_in' as const, is_active: true }],
    }),
    recentlyMessaged: track('recentlyMessaged', new Set<number>()),
    createCampaign: track('createCampaign', 7),
    listCampaigns: track('listCampaigns', []),
    getCampaign: track('getCampaign', null),
    campaignRecipients: track('campaignRecipients', []),
    approveCampaign: track('approveCampaign', true),
    launchCampaign: track('launchCampaign', [11, 12]),
    cancelCampaign: track('cancelCampaign', true),
    recipientForSend: track('recipientForSend', null),
    markRecipient: track('markRecipient', undefined),
    finishCampaignIfDone: track('finishCampaignIfDone', undefined),
    audit: track('audit', undefined),
    ...overrides,
  };
  return { repo, calls };
}

async function makeCrmApp(repo: CrmRepository, { dispatchEnabled = false, secret = null as string | null } = {}) {
  const enqueued: Array<[string, Record<string, unknown>, unknown]> = [];
  const enqueue = async (kind: string, payload: Record<string, unknown>, options?: unknown) => {
    enqueued.push([kind, payload, options]);
    return 'job';
  };
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    crm: { repo, dispatch: { enabled: dispatchEnabled, enqueue }, inboundSecret: secret },
  });
  const post = (url: string, payload: unknown = {}) => app.inject({ method: 'POST', url: `/website${url}`, headers: AUTH_HEADERS, payload: payload as object });
  return { app, post, enqueued };
}

test('toda rota do CRM tem permissão definida', async () => {
  const { app } = await makeCrmApp(makeCrmRepo().repo);
  const routes = app
    .printRoutes({ commonPrefix: false })
    .split('\n')
    .map((line) => /\/website(\/crm\/[a-z_]+)/.exec(line)?.[1])
    .filter((path): path is string => Boolean(path));
  assert.ok(routes.length >= 15);
  for (const path of routes) assert.ok(ROUTE_REQUIREMENTS[path], `sem permissão: ${path}`);
});

test('painel: segmentos na ordem, conferência com as vendas pagas e data do snapshot', async () => {
  const { repo, calls } = makeCrmRepo();
  const { post } = await makeCrmApp(repo);
  const response = await post('/crm/get_overview', { start_date: '2026-11-01', end_date: '2026-11-24' });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.deepEqual(body.segments.map((row: { segment: string }) => row.segment), ['gold', 'silver', 'bronze', 'none']);
  assert.equal(body.reconciliation.matches, true);
  assert.equal(body.segments[0].share_revenue_pct, 75);
  assert.deepEqual(calls.find(([name]) => name === 'summary')![1][0], { referenceDate: null, startDate: '2026-11-01', endDate: '2026-11-24' });
  assert.equal((await post('/crm/get_overview', { start_date: '2026-11-30', end_date: '2026-11-01' })).statusCode, 400);
});

test('lista e exportação: elegibilidade de canal e exportação registrada', async () => {
  const { repo, calls } = makeCrmRepo();
  const { post } = await makeCrmApp(repo);
  const list = (await post('/crm/list_clients', { filters: { segments: ['gold'] }, sort: 'revenue' })).json();
  assert.equal(list.clients[0].channel, 'no_opt_in');
  const listCall = calls.find(([name]) => name === 'listClients')![1][0] as { direction: string; limit: number };
  assert.equal(listCall.direction, 'desc');
  const exported = await post('/crm/export_clients', { filters: { segments: ['gold'] }, format: 'csv' });
  assert.equal(exported.statusCode, 200);
  const audit = calls.find(([name]) => name === 'audit')!;
  assert.deepEqual(audit[1].slice(1, 4), ['create', 'crm_export', 'csv']);
  // Filtro desconhecido é descartado antes de chegar ao banco; valor fora da lista é recusado.
  await post('/crm/list_clients', { filters: { segment: 'gold' } });
  assert.deepEqual((calls.filter(([name]) => name === 'listClients').at(-1)![1][0] as { filters: unknown }).filters, {});
  assert.equal((await post('/crm/list_clients', { filters: { segments: ['platinum'] } })).statusCode, 400);
});

test('campanha: categoria sai do objetivo e o público fica preso ao snapshot', async () => {
  const { repo, calls } = makeCrmRepo();
  const { post } = await makeCrmApp(repo);
  const created = await post('/crm/create_campaign', {
    name: 'Ouro novembro',
    objective: 'promotion',
    template_name: 'campanha_ouro',
    template_variables: ['first_name'],
    filters: { segments: ['gold'] },
  });
  assert.equal(created.statusCode, 200);
  assert.equal(created.json().eligible, 1);
  const [input, recipients] = calls.find(([name]) => name === 'createCampaign')![1] as [Record<string, unknown>, Array<{ variables: string[] }>];
  assert.equal(input.category, 'marketing');
  assert.deepEqual(input.filters, { segments: ['gold'], reference_date: '2026-11-24' });
  assert.deepEqual(recipients[0].variables, ['Claudia']);

  const notice = await post('/crm/create_campaign', { name: 'Aviso', objective: 'service_notice', template_name: 'aviso_frete', filters: {} });
  assert.equal((calls.filter(([name]) => name === 'createCampaign')[1][1][0] as { category: string }).category, 'utility');
  assert.equal(notice.statusCode, 200);
  assert.equal((await post('/crm/create_campaign', { name: 'x', objective: 'promotion', template_name: 'Template Inválido' })).statusCode, 400);
});

test('campanha sem ninguém elegível não é criada', async () => {
  const { repo } = makeCrmRepo({
    audienceCandidates: async () => ({
      reference_date: '2026-11-24',
      candidates: [{ client_id: 1, name: 'Sem opt-in', phone: '11999990000', segment: 'gold', consent: 'unknown', is_active: true }],
    }),
  });
  const { post } = await makeCrmApp(repo);
  const response = await post('/crm/create_campaign', { name: 'x', objective: 'promotion', template_name: 'campanha_ouro' });
  assert.equal(response.statusCode, 400);
});

test('envio: bloqueado com o disparo desligado; ligado, uma tarefa por destinatário com chave', async () => {
  const off = await makeCrmApp(makeCrmRepo().repo);
  assert.equal((await off.post('/crm/launch_campaign', { id: 7 })).statusCode, 409);
  assert.equal(off.enqueued.length, 0);

  const { repo } = makeCrmRepo();
  const on = await makeCrmApp(repo, { dispatchEnabled: true });
  const response = await on.post('/crm/launch_campaign', { id: 7 });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().queued, 2);
  assert.deepEqual(
    on.enqueued.map(([kind, payload, options]) => [kind, payload.recipient_id, (options as { dedupeKey: string }).dedupeKey]),
    [
      [CRM_CAMPAIGN_SEND_JOB, 11, 'crm-campaign:7:11'],
      [CRM_CAMPAIGN_SEND_JOB, 12, 'crm-campaign:7:12'],
    ],
  );
  const notApproved = await makeCrmApp(makeCrmRepo({ launchCampaign: async () => null }).repo, { dispatchEnabled: true });
  assert.equal((await notApproved.post('/crm/launch_campaign', { id: 7 })).statusCode, 409);
});

test('opt-out pela Hyperflow: precisa do segredo e grava pelo telefone', async () => {
  const { repo, calls } = makeCrmRepo();
  const off = await makeCrmApp(repo);
  const call = (app: Awaited<ReturnType<typeof makeCrmApp>>['app'], headers: Record<string, string>, payload: unknown) =>
    app.inject({ method: 'POST', url: '/webhooks/hyperflow/opt_out', headers: { 'content-type': 'application/json', ...headers }, payload: payload as object });
  assert.equal((await call(off.app, {}, { phone: '5511999105888' })).statusCode, 503);
  const on = await makeCrmApp(repo, { secret: 'segredo-123' });
  assert.equal((await call(on.app, { 'x-hub-secret': 'errado' }, { phone: '5511999105888' })).statusCode, 401);
  const ok = await call(on.app, { 'x-hub-secret': 'segredo-123' }, { phone: '+55 (11) 99910-5888', message: 'SAIR' });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(calls.find(([name]) => name === 'optOutByPhone')![1], ['5511999105888', 'WhatsApp: SAIR']);
});

// ── Envio ────────────────────────────────────────────────────────────────────

const recipient = (overrides: Partial<RecipientForSend> = {}): RecipientForSend => ({
  id: 11,
  campaign_id: 7,
  campaign_status: 'sending',
  campaign_name: 'Ouro novembro',
  category: 'marketing',
  template_name: 'campanha_ouro',
  template_language: 'pt_BR',
  client_id: 381,
  name: 'Claudia Teixeira',
  phone: '5511999105888',
  segment: 'gold',
  variables: ['Claudia'],
  status: 'queued',
  consent: 'opt_in',
  ...overrides,
});

const jobContext = (attempts = 1, maxAttempts = 5) => {
  const enqueued: Array<[string, Record<string, unknown>, { runAt?: Date; dedupeKey?: string } | undefined]> = [];
  return {
    enqueued,
    context: {
      job: { id: 'j1', kind: CRM_CAMPAIGN_SEND_JOB, payload: {}, attempts, maxAttempts },
      enqueue: async (kind: string, payload: Record<string, unknown>, options?: { runAt?: Date; dedupeKey?: string }) => {
        enqueued.push([kind, payload, options]);
        return 'job';
      },
    },
  };
};

test('envio de um destinatário: manda para a Hyperflow e marca como enviado', async () => {
  const { repo, calls } = makeCrmRepo({ recipientForSend: async () => recipient() });
  const sent: Array<[string, Record<string, unknown>]> = [];
  const handler = createCampaignSendHandler({
    repo,
    send: async (reason, body) => {
      sent.push([reason, body]);
    },
    now: () => new Date('2026-11-24T13:00:00Z'),
  });
  await handler({ recipient_id: 11 }, jobContext().context);
  assert.equal(sent[0][0], 'campanha_segmento');
  assert.equal(sent[0][1].template, 'campanha_ouro');
  assert.equal(sent[0][1].segmento, 'Ouro');
  assert.deepEqual(sent[0][1].variaveis, ['Claudia']);
  assert.deepEqual(calls.find(([name]) => name === 'markRecipient')![1].slice(0, 2), [11, 'sent']);
});

test('envio: cancelada não envia, opt-out de última hora pula, fora da janela reagenda', async () => {
  const sent: string[] = [];
  const send = async (reason: string) => {
    sent.push(reason);
  };
  const cancelled = createCampaignSendHandler({ repo: makeCrmRepo({ recipientForSend: async () => recipient({ campaign_status: 'cancelled' }) }).repo, send });
  await cancelled({ recipient_id: 11 }, jobContext().context);

  const optedOut = makeCrmRepo({ recipientForSend: async () => recipient({ consent: 'opt_out' }) });
  await createCampaignSendHandler({ repo: optedOut.repo, send })({ recipient_id: 11 }, jobContext().context);
  assert.deepEqual(optedOut.calls.find(([name]) => name === 'markRecipient')![1].slice(0, 2), [11, 'skipped']);

  const sunday = jobContext();
  await createCampaignSendHandler({ repo: makeCrmRepo({ recipientForSend: async () => recipient() }).repo, send, now: () => new Date('2026-11-29T15:00:00Z') })(
    { recipient_id: 11 },
    sunday.context,
  );
  assert.equal(sunday.enqueued[0][2]?.runAt?.toISOString(), '2026-11-30T12:00:00.000Z');
  assert.deepEqual(sent, []);
});

test('envio: falha na última tentativa marca o destinatário como falha', async () => {
  const failing = makeCrmRepo({ recipientForSend: async () => recipient() });
  const handler = createCampaignSendHandler({
    repo: failing.repo,
    send: async () => {
      throw new Error('Hyperflow respondeu 500');
    },
    now: () => new Date('2026-11-24T13:00:00Z'),
  });
  await assert.rejects(handler({ recipient_id: 11 }, jobContext(1, 5).context));
  assert.equal(failing.calls.filter(([name]) => name === 'markRecipient').length, 0);
  await assert.rejects(handler({ recipient_id: 11 }, jobContext(5, 5).context));
  assert.deepEqual(failing.calls.find(([name]) => name === 'markRecipient')![1].slice(0, 2), [11, 'failed']);

  const invalid = makeCrmRepo({ recipientForSend: async () => recipient() });
  await assert.rejects(
    createCampaignSendHandler({
      repo: invalid.repo,
      send: async () => {
        throw new InvalidBroadcastError('Telefone inválido');
      },
      now: () => new Date('2026-11-24T13:00:00Z'),
    })({ recipient_id: 11 }, jobContext(1, 5).context),
  );
  assert.deepEqual(invalid.calls.find(([name]) => name === 'markRecipient')![1].slice(0, 2), [11, 'failed']);
});
