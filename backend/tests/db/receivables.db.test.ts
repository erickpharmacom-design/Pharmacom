import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createPgAccountsRepository } from '../../src/finance/accounts.repository.js';
import { createPgReceivablesRepository } from '../../src/finance/receivables.repository.js';
import { applySaleTerms } from '../../src/finance/sales.js';
import { createPgPaymentsRepository } from '../../src/payments/payments.repository.js';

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

// Commita de verdade (o repositório abre transações próprias): limpa no fim.
test('venda: Pix/cartão entram no caixa, fiado fica fora do faturamento até quitar', { skip }, async () => {
  const created: { sales: number[]; accounts: number[]; user?: string } = { sales: [], accounts: [] };
  const q = <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => pool.query<T>(sql, params);
  try {
    const user = (await q<{ id: string }>(`insert into sessions_hub.users (email, password_hash) values ('fiado@teste.local', 'x') returning id`)).rows[0].id;
    created.user = user;
    const accounts = createPgAccountsRepository(pool);
    const account = await accounts.createAccount(
      { name: 'Conta fiado teste', account_type: 'wallet', is_central: false, is_active: true, notes: null, opening_balance: 0, opening_date: '2026-01-01' },
      user,
    );
    // Usa a InfinitePay que já existe; cria (e apaga no fim) só se não houver.
    let infinite = (await q<{ id: number }>(`select id::int from finance.accounts where lower(name) = 'infinitepay' and is_active limit 1`)).rows[0]?.id;
    if (!infinite) {
      infinite = await accounts.createAccount(
        { name: 'InfinitePay', account_type: 'wallet', is_central: false, is_active: true, notes: null, opening_balance: 0, opening_date: '2026-01-01' },
        user,
      );
      created.accounts.push(infinite);
    }
    created.accounts.push(account);
    await q(`insert into finance.payment_fees (account_id, method, installments, fee_pct) values ($1, 'credit_card', 3, 7.54) on conflict do nothing`, [account]);
    const client = (await q<{ id: number }>('select id::int from contacts.clients limit 1')).rows[0].id;

    /** Venda manual como as funções do banco gravam: "Dinheiro", paga. */
    const sale = async (total: number, source = 'manual_sale') => {
      const so = (await q<{ id: number }>(
        `insert into orders.sale_orders (client_id, status, total_amount, subtotal, notes, created_at)
         values ($1, 'paid', $2, $2, 'Venda manual presencial | Pagamento: Dinheiro', '2026-10-20T15:00:00Z') returning id::int`,
        [client, total],
      )).rows[0].id;
      created.sales.push(so);
      const pay = (await q<{ id: number }>(
        `insert into orders.abacatepay_payments (sale_order_id, external_id, payment_method, status, payment_type, payment_status,
                                                 paid_at, processed_at, total_amount, request_payload)
         values ($1::bigint, 'teste:' || $1::text, 'Dinheiro', 'paid', 'cash', 'paid', now(), now(), $2, jsonb_build_object('source', $3::text))
         returning id::int`,
        [so, total, source],
      )).rows[0].id;
      return { so: String(so), pay: String(pay) };
    };
    const inPaidSales = async (so: string) =>
      (await q('select 1 from orders.v_paid_sales where sale_order_id = $1', [so])).rowCount === 1;

    // Cartão 3x: taxa do cliente gravada, faturamento e entrada pelo valor do pedido.
    const card = await sale(1000);
    assert.equal(await applySaleTerms(pool, { saleOrderId: card.so, paymentId: card.pay, terms: { method: 'credit_card', account_id: account, installments: 3, due_date: null }, userId: user }), 'applied');
    assert.equal(await applySaleTerms(pool, { saleOrderId: card.so, paymentId: card.pay, terms: { method: 'credit_card', account_id: account, installments: 3, due_date: null }, userId: user }), 'already');
    const cardRow = (await q<{ payment_method: string; fee: number; notes: string }>(
      `select p.payment_method, p.fee_value::float8 as fee, so.notes from orders.abacatepay_payments p join orders.sale_orders so on so.id = p.sale_order_id where p.id = $1`,
      [card.pay],
    )).rows[0];
    assert.deepEqual([cardRow.payment_method, cardRow.fee], ['credit_card', 75.4]);
    assert.match(cardRow.notes, /Cartão 3x/);
    assert.equal(await inPaidSales(card.so), true);
    const inflows = async () =>
      (await q<{ type: string; amount: number; ref: string }>(
        `select transaction_type as type, amount::float8 as amount, reference_type as ref from finance.transactions where account_id = $1 order by id`,
        [account],
      )).rows;
    assert.deepEqual(await inflows(), [{ type: 'in', amount: 1000, ref: 'sale_payment' }]);

    // Estorno: saída na mesma conta, uma vez só.
    await q(`update orders.abacatepay_payments set status = 'refunded', payment_status = 'refunded' where id = $1`, [card.pay]);
    await q(`update orders.abacatepay_payments set status = 'disputed' where id = $1`, [card.pay]);
    assert.deepEqual((await inflows()).map((t) => [t.type, t.amount, t.ref]), [['in', 1000, 'sale_payment'], ['out', 1000, 'sale_refund']]);

    // Venda que não é manual não recebe condições.
    const link = await sale(200, 'checkout');
    assert.equal(await applySaleTerms(pool, { saleOrderId: link.so, paymentId: link.pay, terms: { method: 'pix', account_id: account, installments: 1, due_date: null }, userId: user }), 'not_manual');
    // Link pago: entrada na InfinitePay, sem duplicar.
    const payments = createPgPaymentsRepository(pool);
    assert.equal(await payments.recordLinkInflow!(link.pay), true);
    assert.equal(await payments.recordLinkInflow!(link.pay), false);
    assert.ok(infinite);

    // Fiado: sai do faturamento, entra em contas a receber.
    const fiado = await sale(500);
    await applySaleTerms(pool, { saleOrderId: fiado.so, paymentId: fiado.pay, terms: { method: 'fiado', account_id: null, installments: 1, due_date: '2026-11-08' }, userId: user });
    assert.equal(await inPaidSales(fiado.so), false);
    const repo = createPgReceivablesRepository(pool);
    const open = (await repo.list('2026-11-01')).find((r) => String(r.sale_order_id) === fiado.so)!;
    assert.deepEqual([open.amount, open.received, open.origin], [500, 0, 'sale']);
    assert.equal((await repo.openDueBy('2026-11-08')).some((r) => String(r.sale_order_id) === fiado.so), true);

    // Parcial: segue em aberto. Quitado: pago na data do último recebimento.
    assert.deepEqual(await repo.receive({ receivable_id: open.id, account_id: account, amount: 200, date: '2026-11-05' }, user), { settled: false });
    assert.equal(await inPaidSales(fiado.so), false);
    assert.deepEqual(await repo.receive({ receivable_id: open.id, account_id: account, amount: 300, date: '2026-11-07' }, user), { settled: true });
    const paid = (await q<{ sale_date: string }>(`select sale_date::text from orders.v_paid_sales where sale_order_id = $1`, [fiado.so])).rows[0];
    assert.equal(paid.sale_date, '2026-11-07');

    // Desfazer um recebimento de fiado quitado: volta a ficar em aberto e fora do faturamento.
    const receipts = await repo.receipts(open.id);
    assert.equal(receipts.length, 2);
    assert.equal(await repo.undoReceipt(receipts[1].transaction_id, user), 'deleted');
    assert.equal(await inPaidSales(fiado.so), false);
    assert.equal((await repo.list('9999-12-31')).some((r) => r.id === open.id), true);

    // Venda antiga gravada como paga em dinheiro: pode virar fiado; com entrada no caixa, não.
    const old = await sale(80);
    assert.equal((await repo.findManualSale(Number(old.so)))!.blocker, null);
    assert.equal(await repo.markAsFiado(Number(old.so), '2026-10-30', user), 'marked');
    assert.equal(await inPaidSales(old.so), false);
    assert.match((await repo.findManualSale(Number(old.so)))!.blocker!, /contas a receber/);
    const pix = await sale(60);
    await applySaleTerms(pool, { saleOrderId: pix.so, paymentId: pix.pay, terms: { method: 'pix', account_id: account, installments: 1, due_date: null }, userId: user });
    assert.match((await repo.findManualSale(Number(pix.so)))!.blocker!, /caixa/);

    // Tabela de taxas: salva, apaga com null.
    await repo.saveFees(account, 'credit_card', [{ installments: 2, fee_pct: 5.9 }, { installments: 3, fee_pct: null }], user);
    assert.deepEqual((await repo.fees()).filter((f) => f.account_id === account).map((f) => [f.installments, f.fee_pct]), [[2, 5.9]]);
  } finally {
    if (created.sales.length) {
      await q(`delete from finance.transactions where (reference_type in ('sale_payment', 'sale_refund') and reference_id in (select id from orders.abacatepay_payments where sale_order_id = any($1)))
                  or (reference_type = 'receivable' and reference_id in (select id from finance.receivables where sale_order_id = any($1)))`, [created.sales]);
      await q('delete from finance.receivables where sale_order_id = any($1)', [created.sales]);
      await q('delete from finance.sale_payment_terms where sale_order_id = any($1)', [created.sales]);
      await q('delete from orders.abacatepay_payments where sale_order_id = any($1)', [created.sales]);
      await q('delete from orders.sale_orders where id = any($1)', [created.sales]);
    }
    await q(`delete from finance.payment_fees where account_id = any($1)`, [created.accounts]);
    await q(`delete from finance.transactions where account_id = any($1)`, [created.accounts]);
    await q(`delete from finance.accounts where id = any($1)`, [created.accounts]);
    if (created.user) {
      await q('delete from hub.audit_log where user_id = $1', [created.user]);
      await q('delete from sessions_hub.users where id = $1', [created.user]);
    }
  }
});
