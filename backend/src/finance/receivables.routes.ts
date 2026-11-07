import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { ReceivablesRepository } from './receivables.repository.js';
import { todayInSaoPaulo } from './sales.js';

export interface ReceivablesRoutesOptions {
  repo: ReceivablesRepository;
  clientId: string;
  sessions: SessionValidator;
  cache?: TtlCache;
  now?: () => Date;
}

export type ReceivableStatus = 'open' | 'due_today' | 'overdue' | 'settled';

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** RN-33: a vencer, vence hoje, vencido (com dias de atraso) ou quitado. */
export const receivableStatus = (dueDate: string, today: string, settled: boolean): { status: ReceivableStatus; days_late: number } => {
  if (settled) return { status: 'settled', days_late: 0 };
  if (dueDate === today) return { status: 'due_today', days_late: 0 };
  if (dueDate < today) return { status: 'overdue', days_late: daysBetween(dueDate, today) };
  return { status: 'open', days_late: 0 };
};

const cents = (value: number) => Math.round(value * 100) / 100;
const id = { type: 'integer', minimum: 1 };
const money = { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000_000 };
const br = (iso: string) => iso.split('-').reverse().join('/');
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ success: false, message });

/** Telas de faturamento (placar, DRE, vendedores) leem do cache: o fiado recebido muda os números. */
const REVENUE_CACHES = ['sales:', 'orders-sellers:', 'sellers:', 'scoreboard:', 'crm:', 'income-statement:', 'top-products:'];

export const receivablesRoutes: FastifyPluginAsync<ReceivablesRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  const today = () => todayInSaoPaulo(now());
  const revenueChanged = () => {
    for (const prefix of REVENUE_CACHES) cache?.invalidate(prefix);
  };

  app.post<{ Body: { settled_since?: string } | undefined }>(
    '/finance/list_receivables',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', properties: { settled_since: date } } } },
    async (request, reply) => {
      const day = today();
      const since = request.body?.settled_since ?? `${day.slice(0, 7)}-01`;
      try {
        const [rows, accounts] = await Promise.all([repo.list(since), repo.accounts()]);
        const receivables = rows.map((row) => ({
          ...row,
          open_amount: cents(row.amount - row.received),
          ...receivableStatus(row.due_date, day, row.settled_on !== null),
        }));
        return { success: true, today: day, receivables, accounts };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/get_receivable_receipts',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        return { success: true, receipts: await repo.receipts(request.body.id) };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-34: data, conta e valor; parcial deixa o restante em aberto.
  app.post<{ Body: { receivable_id: number; account_id: number; amount: number; date: string } }>(
    '/finance/receive_receivable',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['receivable_id', 'account_id', 'amount', 'date'],
          properties: { receivable_id: id, account_id: id, amount: money, date },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const day = today();
      if (body.date > day) return bad(reply, 'Recebimento com data futura ainda não é aceito.');
      try {
        const receivable = (await repo.list('9999-12-31')).find((row) => row.id === body.receivable_id);
        if (!receivable) return reply.code(404).send({ success: false, message: 'Fiado não encontrado ou já quitado.' });
        const open = cents(receivable.amount - receivable.received);
        const amount = cents(body.amount);
        if (amount > open) return bad(reply, `Falta receber ${brl(open)}. Informe até esse valor.`);
        const account = (await repo.accounts()).find((item) => item.id === body.account_id);
        if (!account || !account.is_active) return bad(reply, 'Conta não encontrada ou desativada.');
        if (body.date < account.opening_date) return bad(reply, `A conta ${account.name} começa em ${br(account.opening_date)}. Use uma data a partir da abertura.`);
        const result = await repo.receive({ ...body, amount }, request.sessionUserId!);
        if (result.settled) {
          revenueChanged();
          await repo.processAcquisition(receivable.sale_order_id);
        }
        return { success: true, settled: result.settled };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { transaction_id: number } }>(
    '/finance/undo_receivable_receipt',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['transaction_id'], properties: { transaction_id: id } } } },
    async (request, reply) => {
      try {
        const result = await repo.undoReceipt(request.body.transaction_id, request.sessionUserId!);
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Recebimento não encontrado.' });
        revenueChanged();
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { sale_order_id: number } }>(
    '/finance/find_manual_sale',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['sale_order_id'], properties: { sale_order_id: id } } } },
    async (request, reply) => {
      try {
        const sale = await repo.findManualSale(request.body.sale_order_id);
        if (!sale) return reply.code(404).send({ success: false, message: 'Venda não encontrada.' });
        return { success: true, sale };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { q: string } }>(
    '/finance/search_manual_sales',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['q'], properties: { q: { type: 'string', minLength: 1, maxLength: 80 } } } },
    },
    async (request, reply) => {
      try {
        return { success: true, sales: await repo.searchManualSales(request.body.q) };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-35: corrige venda manual gravada como paga que ainda está em aberto.
  app.post<{ Body: { sale_order_id: number; due_date: string } }>(
    '/finance/mark_sale_fiado',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['sale_order_id', 'due_date'], properties: { sale_order_id: id, due_date: date } } },
    },
    async (request, reply) => {
      try {
        const sale = await repo.findManualSale(request.body.sale_order_id);
        if (!sale) return reply.code(404).send({ success: false, message: 'Venda não encontrada.' });
        if (sale.blocker) return bad(reply, sale.blocker);
        if ((await repo.markAsFiado(request.body.sale_order_id, request.body.due_date, request.sessionUserId!)) === 'blocked') {
          return bad(reply, 'Esta venda não pode virar fiado.');
        }
        revenueChanged();
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // Sino: vence hoje e vencidos, até receber (RN-36).
  app.post('/finance/get_receivable_alerts', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    const day = today();
    try {
      const rows = await repo.openDueBy(day);
      return {
        success: true,
        today: day,
        due_today: rows.filter((row) => row.due_date === day),
        overdue: rows.filter((row) => row.due_date < day),
      };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  // ── Taxas e contas para a venda manual ───────────────────────────────────────

  app.post('/finance/get_sale_payment_options', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      const [accounts, fees] = await Promise.all([repo.accounts(), repo.fees()]);
      return {
        success: true,
        today: today(),
        accounts: accounts.filter((item) => item.is_active).map(({ id: accountId, name, is_central, opening_date }) => ({ id: accountId, name, is_central, opening_date })),
        fees,
      };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { account_id: number; method: 'pix' | 'credit_card'; rows: Array<{ installments: number; fee_pct: number | null }> } }>(
    '/finance/save_payment_fees',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['account_id', 'method', 'rows'],
          properties: {
            account_id: id,
            method: { type: 'string', enum: ['pix', 'credit_card'] },
            rows: {
              type: 'array',
              minItems: 1,
              maxItems: 12,
              items: {
                type: 'object',
                required: ['installments', 'fee_pct'],
                properties: {
                  installments: { type: 'integer', minimum: 1, maximum: 12 },
                  fee_pct: { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 99 }] },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const { account_id: accountId, method, rows } = request.body;
      if (method === 'pix' && rows.some((row) => row.installments !== 1)) return bad(reply, 'Pix não tem parcelas.');
      if (new Set(rows.map((row) => row.installments)).size !== rows.length) return bad(reply, 'Parcela repetida.');
      try {
        if (!(await repo.accounts()).some((item) => item.id === accountId)) return bad(reply, 'Conta não encontrada.');
        await repo.saveFees(accountId, method, rows.map((row) => ({ installments: row.installments, fee_pct: row.fee_pct === null ? null : Math.round(row.fee_pct * 1000) / 1000 })), request.sessionUserId!);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
