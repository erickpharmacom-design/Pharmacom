import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgAccountsRepository } from '../../src/finance/accounts.repository.js';
import { OWN_NAMES, suggestMatches } from '../../src/finance/statement-match.js';
import { parseStatement } from '../../src/finance/statement-parse.js';
import { createPgStatementRepository } from '../../src/finance/statement.repository.js';

// Roda só contra o Postgres do Docker (npm run test:db). Nunca contra produção.
const url = process.env.TEST_DATABASE_URL;
const skip = !url ? 'TEST_DATABASE_URL não definido (rode npm run test:db)' : false;

let pool: pg.Pool;
before(() => {
  if (!url) return;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('TEST_DATABASE_URL precisa ser local');
  pool = new pg.Pool({ connectionString: url, max: 4 });
});
after(async () => pool?.end());

const ofx = (rows: Array<[string, string, string, string, string]>) =>
  `<OFX><BANKTRANLIST>${rows
    .map(([fitid, at, amount, name, memo]) => `<STMTTRN><DTPOSTED>${at}<TRNAMT>${amount}<FITID>${fitid}<NAME>${name}<MEMO>${memo}</STMTTRN>`)
    .join('')}</BANKTRANLIST></OFX>`;

const CSV = `INITIAL_BALANCE;CREDITS;DEBITS;FINAL_BALANCE
1.000,00;5.000,00;-300,00;5.700,00

RELEASE_DATE;TRANSACTION_TYPE;REFERENCE_ID;TRANSACTION_NET_AMOUNT;PARTIAL_BALANCE
20-10-2026;Pix recebido BIOPHARMA QUIMICO NACIONAL LTDA;111;5.000,00;6.000,00
21-10-2026;Pagamento Facebook;222;-300,00;5.700,00
`;

// Commita de verdade (o repositório abre transações próprias): limpa no fim.
test('importa, sugere, lança (venda, transferência, outros), desfaz e não duplica ao reimportar', { skip }, async () => {
  const created: { accounts: number[]; sales: number[]; user?: string } = { accounts: [], sales: [] };
  const q = <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => pool.query<T>(sql, params);
  try {
    const user = (await q<{ id: string }>(`insert into sessions_hub.users (email, password_hash) values ('extrato@teste.local', 'x') returning id`)).rows[0].id;
    created.user = user;
    const accounts = createPgAccountsRepository(pool);
    const base = { account_type: 'wallet' as const, is_central: false, is_active: true, notes: null, opening_balance: 0, opening_date: '2026-10-01' };
    const infinite = await accounts.createAccount({ ...base, name: 'Extrato teste A' }, user);
    const mercado = await accounts.createAccount({ ...base, name: 'Extrato teste B' }, user);
    created.accounts.push(infinite, mercado);

    const client = (await q<{ id: number }>('select id::int from contacts.clients limit 1')).rows[0].id;
    const sale = (await q<{ id: number }>(
      `insert into orders.sale_orders (client_id, status, total_amount, subtotal, created_at) values ($1, 'paid', 1881.37, 1881.37, '2026-10-20T14:00:00Z') returning id::int`,
      [client],
    )).rows[0].id;
    created.sales.push(sale);
    const payment = (await q<{ id: number }>(
      `insert into orders.abacatepay_payments (sale_order_id, external_id, payment_method, status, payment_type, payment_status, paid_at, total_amount)
       values ($1::bigint, 'extrato:' || $1::text, 'pix', 'paid', 'pix', 'paid', '2026-10-20T14:00:00Z', 1881.37) returning id::int`,
      [sale],
    )).rows[0].id;

    const repo = createPgStatementRepository(pool);
    const first = await repo.importStatement(
      {
        accountId: infinite,
        fileName: 'a.ofx',
        parsed: parseStatement(
          ofx([
            ['f1', '20261020110500', '1881.37', 'Pix CLIENTE TESTE', 'Recebido'],
            ['f2', '20261020120000', '-5000.00', 'Pix 53.280.601 WALLACE JUNIO BORGES BONIFACIO', 'Enviado'],
          ]),
        ),
      },
      user,
    );
    assert.deepEqual([first.lines_total, first.lines_new], [2, 2]);
    // Reimportar o mesmo arquivo não duplica.
    assert.equal((await repo.importStatement({ accountId: infinite, fileName: 'a.ofx', parsed: parseStatement(ofx([['f1', '20261020110500', '1881.37', 'x', 'y']])) }, user)).lines_new, 0);
    await repo.importStatement({ accountId: mercado, fileName: 'b.csv', parsed: parseStatement(CSV) }, user);

    const pending = (await repo.pendingLines()).filter((line) => created.accounts.includes(line.account_id)).map((line) => ({ ...line, posted_at: new Date(line.posted_at).toISOString() }));
    assert.equal(pending.length, 4);
    const data = await repo.matchData({ startDate: '2026-10-20', endDate: '2026-10-21' });
    assert.ok(data.sales.some((item) => item.payment_id === payment));
    const suggestions = suggestMatches(pending, data, { ownNames: OWN_NAMES, cardAutoSince: {} });
    const byDescription = (text: string) => pending.find((line) => line.description.includes(text))!;
    const pix = byDescription('CLIENTE TESTE');
    const sent = byDescription('WALLACE');
    const received = byDescription('BIOPHARMA');
    const facebook = byDescription('Facebook');
    assert.deepEqual([suggestions.get(pix.id)?.action, suggestions.get(pix.id)?.payment_id], ['sale', payment]);
    assert.deepEqual([suggestions.get(sent.id)?.action, suggestions.get(sent.id)?.counterpart_line_id], ['transfer', received.id]);

    assert.deepEqual(await repo.apply({ line_id: pix.id, action: 'sale', payment_id: payment }, user), { ok: true });
    // A mesma venda não entra duas vezes.
    assert.equal((await repo.apply({ line_id: pix.id, action: 'sale', payment_id: payment }, user)).ok, false);
    assert.deepEqual(await repo.apply({ line_id: sent.id, action: 'transfer', counterpart_line_id: received.id }, user), { ok: true });
    assert.deepEqual(await repo.apply({ line_id: facebook.id, action: 'other', category: 'Outros' }, user), { ok: true });

    const balances = await accounts.listAccounts('2026-10-31');
    const balance = (id: number) => balances.find((item) => item.id === id)?.balance;
    assert.equal(balance(infinite), 1881.37 - 5000);
    assert.equal(balance(mercado), 5000 - 300);
    const posted = await repo.listLines({ accountId: mercado, status: 'posted', startDate: null, endDate: null });
    assert.deepEqual(posted.map((line) => line.result_label).sort(), ['Pagamento Facebook', 'Transferência de Extrato teste A']);
    const sold = (await repo.listLines({ accountId: infinite, status: 'posted', startDate: null, endDate: null })).find((line) => line.id === pix.id);
    assert.equal(sold?.sale_order_id, sale);

    // Ligar a uma movimentação que já existia: desfazer só desliga.
    const manual = await accounts.createMovement({ account_id: infinite, transaction_type: 'in', amount: 50, date: '2026-10-22', category: 'Outros', description: null }, user);
    await repo.importStatement({ accountId: infinite, fileName: 'c.ofx', parsed: parseStatement(ofx([['f3', '20261022100000', '50.00', 'Pix X', 'Recebido']])) }, user);
    const extra = (await repo.pendingLines()).find((line) => line.account_id === infinite)!;
    assert.equal((await repo.apply({ line_id: extra.id, action: 'existing', transaction_id: manual }, user)).ok, true);
    assert.equal((await repo.undo(extra.id, user)).ok, true);
    assert.equal((await q('select 1 from finance.transactions where id = $1', [manual])).rows.length, 1);

    // Desfazer a transferência apaga as duas pontas e devolve as duas linhas.
    assert.equal((await repo.undo(received.id, user)).ok, true);
    const back = await q<{ status: string }>('select status from finance.statement_lines where id = any($1)', [[sent.id, received.id]]);
    assert.deepEqual(back.rows.map((row) => row.status), ['pending', 'pending']);
    assert.equal((await accounts.listAccounts('2026-10-31')).find((item) => item.id === mercado)?.balance, -300);

    // Apagar a movimentação em Contas devolve a linha para conferir.
    const facebookTx = (await q<{ transaction_id: number }>('select transaction_id::int from finance.statement_lines where id = $1', [facebook.id])).rows[0].transaction_id;
    assert.equal(await accounts.deleteTransaction(facebookTx, user), 'deleted');
    assert.equal((await q<{ status: string }>('select status from finance.statement_lines where id = $1', [facebook.id])).rows[0].status, 'pending');

    const summary = (await repo.summaries()).find((item) => item.account_id === mercado)!;
    assert.deepEqual([summary.bank_balance, summary.bank_balance_day, summary.bank_opening_balance, summary.bank_opening_day], [5700, '2026-10-21', 1000, '2026-10-20']);
  } finally {
    await q('delete from finance.statement_lines where account_id = any($1)', [created.accounts]);
    await q('delete from finance.statement_imports where account_id = any($1)', [created.accounts]);
    await q(`delete from finance.transactions where account_id = any($1)`, [created.accounts]);
    if (created.sales.length) {
      await q('delete from orders.abacatepay_payments where sale_order_id = any($1)', [created.sales]);
      await q('delete from orders.sale_orders where id = any($1)', [created.sales]);
    }
    await q(`delete from finance.accounts where id = any($1)`, [created.accounts]);
    if (created.user) {
      await q('delete from hub.audit_log where user_id = $1', [created.user]);
      await q('delete from sessions_hub.users where id = $1', [created.user]);
    }
  }
});
