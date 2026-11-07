import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';
import { CATEGORY, namesMatch, suggestMatches, type MatchLine } from '../src/finance/statement-match.js';
import { decodeStatement, parseMercadoPagoCsv, parseOfx, parseStatement, StatementParseError } from '../src/finance/statement-parse.js';
import type { ApplyItem, StatementRepository } from '../src/finance/statement.repository.js';
import { AUTH_HEADERS, CLIENT_ID, ORIGIN, makeDashboardRepo, makeRepo } from './helpers.js';

const OFX = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS>
    <BANKTRANLIST>
      <DTSTART>20260808000000</DTSTART>
      <DTEND>20261107235959</DTEND>
      <STMTTRN>
        <TRNTYPE>DEBIT</TRNTYPE>
        <DTPOSTED>20261107122701</DTPOSTED>
        <TRNAMT>-38509.63</TRNAMT>
        <FITID>8899167697</FITID>
        <NAME>Pix 53.280.601 WALLACE JUNIO BORGES BONIFACIO</NAME>
        <MEMO>Enviado</MEMO>
      </STMTTRN>
      <STMTTRN>
        <TRNTYPE>CREDIT</TRNTYPE>
        <DTPOSTED>20261106012801</DTPOSTED>
        <TRNAMT>2581.04</TRNAMT>
        <FITID>8884798923</FITID>
        <NAME>Vendas</NAME>
        <MEMO>Depósito InfinitePay</MEMO>
      </STMTTRN>
      <STMTTRN>
        <TRNTYPE>CREDIT</TRNTYPE>
        <DTPOSTED>20260808</DTPOSTED>
        <TRNAMT>0.00</TRNAMT>
        <FITID>zero</FITID>
        <NAME>Zerada</NAME>
      </STMTTRN>
    </BANKTRANLIST>
    <LEDGERBAL><BALAMT>0</BALAMT></LEDGERBAL>
  </STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

const CSV = `INITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE
29.274,50;5.450,00;-32.551,11;2.173,39

RELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE
04-11-2026;Pagamento com Pix Ebanx Instituicao de Pagamentos LTDA;186765699293;-21.071,20;8.203,30
05-11-2026;Pix enviado Phc Marketing e Solucao Ltda;171373214885;-5.450,00;2.753,30
05-11-2026;Reembolso de transferência enviada Phc Marketing e Solucao Ltda;171373214885;5.450,00;2.753,30
06-11-2026;Pix enviado  Pedro   Orlando;188200780352;-2.515,00;238,30
`;

test('OFX: data em Brasília, valor com sinal, FITID como chave; linha zerada sai; saldo do OFX não é usado', () => {
  const parsed = parseOfx(OFX);
  assert.equal(parsed.format, 'ofx');
  assert.equal(parsed.period_start, '2026-08-08');
  assert.equal(parsed.period_end, '2026-11-07');
  assert.equal(parsed.opening_balance, null);
  assert.equal(parsed.lines.length, 2);
  const [pix, card] = parsed.lines;
  assert.equal(pix.external_key, 'ofx:8899167697');
  assert.equal(pix.amount, -38509.63);
  assert.equal(pix.posted_at, '2026-11-07T15:27:01.000Z');
  assert.equal(pix.has_time, true);
  assert.equal(pix.description, 'Pix 53.280.601 WALLACE JUNIO BORGES BONIFACIO');
  assert.equal(pix.memo, 'Enviado');
  // 01:28 em Brasília ainda é dia 06.
  assert.equal(card.posted_at, '2026-11-06T04:28:01.000Z');
  assert.equal(card.memo, 'Depósito InfinitePay');
});

test('OFX com fuso no DTPOSTED respeita o fuso', () => {
  const parsed = parseOfx(OFX.replace('20261107122701', '20261107122701[-5:EST]'));
  assert.equal(parsed.lines[0].posted_at, '2026-11-07T17:27:01.000Z');
});

test('arquivo em UTF-8 lê acentos; em Windows-1252 também', () => {
  assert.equal(decodeStatement(new TextEncoder().encode('﻿Depósito')), 'Depósito');
  assert.equal(decodeStatement(Uint8Array.from([0x44, 0x65, 0x70, 0xf3, 0x73])), 'Depós');
});

test('CSV do Mercado Pago: formato brasileiro, saldo do banco, chave única mesmo com referência repetida', () => {
  const parsed = parseMercadoPagoCsv(CSV);
  assert.equal(parsed.format, 'mercadopago_csv');
  assert.equal(parsed.opening_balance, 29274.5);
  assert.equal(parsed.closing_balance, 2173.39);
  assert.equal(parsed.period_start, '2026-11-04');
  assert.equal(parsed.period_end, '2026-11-06');
  assert.equal(parsed.lines.length, 4);
  assert.equal(parsed.lines[0].amount, -21071.2);
  assert.equal(parsed.lines[0].balance_after, 8203.3);
  assert.equal(parsed.lines[0].posted_at, '2026-11-04T15:00:00.000Z');
  assert.equal(parsed.lines[0].has_time, false);
  assert.equal(parsed.lines[3].description, 'Pix enviado Pedro Orlando');
  assert.equal(new Set(parsed.lines.map((line) => line.external_key)).size, 4);
});

test('formato descoberto pelo conteúdo; desconhecido vira erro claro', () => {
  assert.equal(parseStatement(OFX).format, 'ofx');
  assert.equal(parseStatement(CSV).format, 'mercadopago_csv');
  assert.throws(() => parseStatement('data,valor\n1,2'), StatementParseError);
  assert.throws(() => parseOfx('<OFX></OFX>'), /Nenhum lançamento/);
});

const line = (id: number, overrides: Partial<MatchLine>): MatchLine => ({
  id,
  account_id: 3,
  posted_at: '2026-10-07T15:00:00.000Z',
  amount: 100,
  description: 'Pix',
  memo: null,
  bank_ref: null,
  ...overrides,
});
const EMPTY = { transactions: [], sales: [], expenses: [] };
const CONTEXT = { ownNames: ['Wallace Junio Borges Bonifacio', 'Biopharma Quimico Nacional', 'PHC Marketing e Solucao'], cardAutoSince: {} };

test('transferência entre contas: mesmo valor, sinal oposto e as duas pontas em nome da empresa; Pix de cliente não junta', () => {
  const lines = [
    line(1, { amount: -23186.42, description: 'Pix 53.280.601 WALLACE JUNIO BORGES BONIFACIO', memo: 'Enviado', posted_at: '2026-10-07T13:00:00.000Z' }),
    line(2, { account_id: 4, amount: 23186.42, description: 'Pix recebido BIOPHARMA QUIMICO NACIONAL LTDA' }),
    line(3, { amount: 500, description: 'Pix CLIENTE QUALQUER', posted_at: '2026-10-08T13:00:00.000Z' }),
    line(4, { account_id: 4, amount: -500, description: 'Pix enviado Wallace Junio Borges Bonifacio', posted_at: '2026-10-08T15:00:00.000Z' }),
  ];
  const result = suggestMatches(lines, EMPTY, CONTEXT);
  assert.deepEqual([result.get(1)?.action, result.get(1)?.counterpart_line_id, result.get(1)?.selected], ['transfer', 2, true]);
  assert.equal(result.get(2)?.counterpart_line_id, 1);
  assert.notEqual(result.get(3)?.action, 'transfer');
  assert.notEqual(result.get(4)?.action, 'transfer');
});

test('saída e devolução com a mesma referência se anulam (ignorar as duas)', () => {
  const result = suggestMatches(
    [
      line(1, { account_id: 4, amount: -5450, bank_ref: '171373214885', description: 'Pix enviado Phc Marketing e Solucao Ltda' }),
      line(2, { account_id: 4, amount: 5450, bank_ref: '171373214885', description: 'Reembolso de transferência enviada Phc Marketing' }),
    ],
    EMPTY,
    CONTEXT,
  );
  assert.equal(result.get(1)?.action, 'ignore');
  assert.equal(result.get(2)?.action, 'ignore');
  assert.equal(result.get(1)?.selected, true);
});

test('já lançada no HUB: liga à movimentação; duas parecidas não vêm marcadas', () => {
  const tx = (id: number, day: string) => ({ id, account_id: 3, transaction_type: 'in' as const, amount: 215, occurred_at: `${day}T15:00:00.000Z`, label: 'Venda #900' });
  const one = suggestMatches([line(1, { amount: 215 })], { ...EMPTY, transactions: [tx(50, '2026-10-07')] }, CONTEXT).get(1);
  assert.deepEqual([one?.action, one?.transaction_id, one?.selected], ['existing', 50, true]);
  const two = suggestMatches([line(1, { amount: 215 })], { ...EMPTY, transactions: [tx(50, '2026-10-09'), tx(51, '2026-10-07')] }, CONTEXT).get(1);
  assert.deepEqual([two?.action, two?.transaction_id, two?.selected], ['existing', 51, false]);
  // Outra conta ou mais de 3 dias: não liga.
  const far = suggestMatches([line(1, { amount: 215 })], { ...EMPTY, transactions: [tx(50, '2026-10-20')] }, CONTEXT).get(1);
  assert.notEqual(far?.action, 'existing');
});

test('Pix de cliente: venda com mesmo valor e nome vem marcada; só valor, ou várias, ficam para conferir', () => {
  const sale = (paymentId: number, name: string) => ({ payment_id: paymentId, sale_order_id: paymentId + 1000, total: 1881, at: '2026-10-07T12:00:00.000Z', client_name: name, method: 'pix' });
  const pix = line(1, { amount: 1881, description: 'Pix ROBERTO FERRARI BULGARELLI', memo: 'Recebido' });
  const named = suggestMatches([pix], { ...EMPTY, sales: [sale(1, 'Ana Souza'), sale(2, 'Roberto Ferrari')] }, CONTEXT).get(1);
  assert.deepEqual([named?.action, named?.payment_id, named?.selected, named?.sales.length], ['sale', 2, true, 2]);
  const amountOnly = suggestMatches([pix], { ...EMPTY, sales: [sale(1, 'Ana Souza')] }, CONTEXT).get(1);
  assert.deepEqual([amountOnly?.action, amountOnly?.selected], ['sale', false]);
  // A mesma venda não é sugerida para duas linhas.
  const twice = suggestMatches([pix, line(2, { ...pix, id: 2, posted_at: '2026-10-07T16:00:00.000Z' })], { ...EMPTY, sales: [sale(2, 'Roberto Ferrari')] }, CONTEXT);
  assert.equal(twice.get(1)?.action, 'sale');
  assert.notEqual(twice.get(2)?.action, 'sale');
  assert.equal(twice.get(2)?.selected, false);
});

test('regras: sócio sem outra ponta é transferência para outro banco; repasse de cartão; devolvido; resto vai como Outros', () => {
  const result = suggestMatches(
    [
      line(1, { account_id: 4, amount: -600, description: 'Pix enviado Wallace Junio Borges Bonifacio' }),
      line(2, { amount: 2581.04, description: 'Vendas', memo: 'Depósito InfinitePay', posted_at: '2026-11-06T04:28:01.000Z' }),
      line(3, { amount: 2855.01, description: 'Venda Nitro', memo: 'Depósito InfinitePay', posted_at: '2026-08-11T13:45:53.000Z' }),
      line(4, { amount: -220, description: 'WAGNER MIGUEL PALLAURO', memo: 'Devolvido' }),
      line(5, { account_id: 4, amount: -406.34, description: 'Pagamento Facebook' }),
      line(6, { amount: 210, description: 'Pix MVCC CONSULTORIA LTDA', memo: 'Recebido' }),
      line(7, { account_id: 4, amount: -21071.2, description: 'Pagamento com Pix Ebanx Instituicao de Pagamentos LTDA' }),
    ],
    EMPTY,
    { ...CONTEXT, cardAutoSince: { 3: '2026-11-01' } },
  );
  assert.deepEqual([result.get(1)?.action, result.get(1)?.category, result.get(1)?.selected], ['external_transfer', CATEGORY.externalOut, true]);
  // Depois que o cartão entra sozinho no caixa, o repasse contaria duas vezes.
  assert.deepEqual([result.get(2)?.action, result.get(2)?.selected], ['ignore', false]);
  assert.deepEqual([result.get(3)?.action, result.get(3)?.category], ['other', CATEGORY.cardSettlement]);
  assert.equal(result.get(4)?.category, CATEGORY.pixRefund);
  assert.deepEqual([result.get(5)?.action, result.get(5)?.category, result.get(5)?.selected], ['other', CATEGORY.other, true]);
  assert.deepEqual([result.get(6)?.category, result.get(6)?.selected], [CATEGORY.otherIn, false]);
  assert.deepEqual([result.get(7)?.category, result.get(7)?.selected], [CATEGORY.goods, false]);
});

test('Pix para o sócio depois do último dia importado da outra conta fica esperando a outra ponta', () => {
  const sent = line(1, { amount: -38509.63, description: 'Pix 53.280.601 WALLACE JUNIO BORGES BONIFACIO', posted_at: '2026-11-07T15:27:01.000Z' });
  const waiting = suggestMatches([sent], EMPTY, { ...CONTEXT, lastDayByAccount: { 3: '2026-11-07', 4: '2026-11-06' } }).get(1);
  assert.deepEqual([waiting?.action, waiting?.selected], ['external_transfer', false]);
  assert.match(waiting?.reason ?? '', /ainda não tem extrato/);
  const done = suggestMatches([sent], EMPTY, { ...CONTEXT, lastDayByAccount: { 3: '2026-11-07', 4: '2026-11-07' } }).get(1);
  assert.equal(done?.selected, true);
});

test('despesa em aberto com o mesmo valor perto do vencimento é sugerida', () => {
  const result = suggestMatches(
    [line(1, { account_id: 4, amount: -12500, description: 'Pix enviado Core Crm Consultoria e Planejamento Empresarial Ltda', posted_at: '2026-10-26T15:00:00.000Z' })],
    { ...EMPTY, expenses: [{ id: 7, description: 'CRM', counterparty: 'Core CRM Consultoria', remaining: 12500, due_date: '2026-10-25' }] },
    CONTEXT,
  );
  assert.deepEqual([result.get(1)?.action, result.get(1)?.expense_id, result.get(1)?.selected], ['expense', 7, true]);
});

test('nomes: primeiro nome ou duas palavras em comum, sem acento', () => {
  assert.equal(namesMatch('Pix JOSÉ SILAS DE JESUS', 'Jose Silas'), true);
  assert.equal(namesMatch('Pix 53.280.601 WALLACE JUNIO', 'Maria Wallace'), false);
  assert.equal(namesMatch('Pix ANA', null), false);
});

function makeStatementRepo() {
  const applied: ApplyItem[] = [];
  const imports: unknown[] = [];
  const repo: StatementRepository = {
    accountExists: async (accountId) => accountId !== 99,
    importStatement: async (input) => {
      imports.push(input);
      return { import_id: 1, lines_total: input.parsed.lines.length, lines_new: input.parsed.lines.length };
    },
    summaries: async () => [],
    listLines: async () => [],
    pendingLines: async () => [],
    matchData: async () => ({ transactions: [], sales: [], expenses: [], cardAutoSince: {} }),
    options: async () => ({ line: null, sales: [], transactions: [], expenses: [], lines: [] }),
    apply: async (item) => {
      applied.push(item);
      return item.line_id === 13 ? { ok: false, message: 'Esta linha já foi conferida.' } : { ok: true };
    },
    undo: async () => ({ ok: true }),
  };
  return { repo, applied, imports };
}

async function setup() {
  const statement = makeStatementRepo();
  const app = await buildApp({
    config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID },
    repo: makeRepo(),
    dashboardRepo: makeDashboardRepo().repo,
    statementRepo: statement.repo,
  });
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url: `/website/finance/${url}`, headers: AUTH_HEADERS, payload });
  return { app, post, ...statement };
}

test('importação: lê o arquivo, recusa formato desconhecido e conta inexistente', async () => {
  const { app, post, imports } = await setup();
  const ok = await post('import_statement', { account_id: 4, file_name: 'a/b.csv', content_base64: Buffer.from(CSV).toString('base64') });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().lines_new, 4);
  assert.equal(ok.json().format, 'mercadopago_csv');
  assert.equal((imports[0] as { fileName: string }).fileName, 'a_b.csv');
  const unknown = await post('import_statement', { account_id: 4, file_name: 'x.txt', content_base64: Buffer.from('oi').toString('base64') });
  assert.equal(unknown.statusCode, 400);
  assert.match(unknown.json().message, /Formato não reconhecido/);
  assert.equal((await post('import_statement', { account_id: 99, file_name: 'x.ofx', content_base64: Buffer.from(OFX).toString('base64') })).statusCode, 404);
  await app.close();
});

test('conferência: transferência lança as duas pontas uma vez; sem a opção da ação, a linha volta com erro', async () => {
  const { app, post, applied } = await setup();
  const res = await post('apply_statement_lines', {
    items: [
      { line_id: 1, action: 'transfer', counterpart_line_id: 2 },
      { line_id: 2, action: 'transfer', counterpart_line_id: 1 },
      { line_id: 3, action: 'sale' },
      { line_id: 4, action: 'other', category: ' Outros ' },
      { line_id: 13, action: 'ignore' },
    ],
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().applied, 3);
  assert.equal(res.json().failed, 2);
  assert.deepEqual(
    applied.map((item) => item.line_id),
    [1, 4, 13],
  );
  assert.deepEqual(applied[1], { line_id: 4, action: 'other', category: 'Outros' });
  assert.match(res.json().results.find((item: { line_id: number }) => item.line_id === 3).message, /Falta escolher/);
  await app.close();
});
