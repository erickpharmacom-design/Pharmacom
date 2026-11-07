import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import { ACCOUNT_TYPES, type AccountInput, type AccountsRepository } from './accounts.repository.js';

export interface AccountsRoutesOptions {
  repo: AccountsRepository;
  clientId: string;
  sessions: SessionValidator;
  /** Relógio (testes fixam o dia de hoje). */
  now?: () => Date;
}

/** "2026-11-08": hoje no horário de Brasília. */
const todayIn = (now: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

const cents = (value: number) => Math.round(value * 100) / 100;
const text = (max: number) => ({ type: 'string', minLength: 1, maxLength: max });
const optionalText = (max: number) => ({ anyOf: [{ type: 'null' }, { type: 'string', maxLength: max }] });
const id = { type: 'integer', minimum: 1 };
const money = { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000_000 };
const trimOrNull = (value: string | null | undefined) => value?.trim() || null;

const accountBody = {
  type: 'object',
  required: ['name', 'account_type', 'opening_balance', 'opening_date'],
  properties: {
    id,
    name: text(60),
    account_type: { type: 'string', enum: [...ACCOUNT_TYPES] },
    is_central: { type: 'boolean' },
    is_active: { type: 'boolean' },
    notes: optionalText(300),
    opening_balance: { type: 'number', minimum: -1_000_000_000, maximum: 1_000_000_000 },
    opening_date: date,
  },
};

type AccountBody = Omit<AccountInput, 'is_central' | 'is_active' | 'notes'> &
  Partial<Pick<AccountInput, 'is_central' | 'is_active' | 'notes'>> & { id?: number };

const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ success: false, message });

// Contas e livro-caixa (área "Contas e transferências"; o guard de permissão confere a ação).
export const accountsRoutes: FastifyPluginAsync<AccountsRoutesOptions> = async (
  app,
  { repo, clientId, sessions, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  const toInput = (body: AccountBody): AccountInput => ({
    name: body.name.trim(),
    account_type: body.account_type,
    is_central: body.is_central ?? false,
    is_active: body.is_active ?? true,
    notes: trimOrNull(body.notes),
    opening_balance: cents(body.opening_balance),
    opening_date: body.opening_date,
  });

  /** Conta ativa e já aberta na data; senão a mensagem do problema. */
  const checkAccount = async (accountId: number, day: string) => {
    const account = (await repo.listAccounts(day)).find((item) => item.id === accountId);
    if (!account) return { error: 'Conta não encontrada.' };
    if (!account.is_active) return { error: `A conta ${account.name} está desativada.` };
    if (day < account.opening_date) {
      return { error: `A conta ${account.name} começa em ${account.opening_date.split('-').reverse().join('/')}. Use uma data a partir da abertura.` };
    }
    return { account };
  };

  app.post<{ Body: { date?: string } | undefined }>(
    '/finance/list_accounts',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', properties: { date } } } },
    async (request, reply) => {
      const day = request.body?.date ?? todayIn(now());
      try {
        const accounts = await repo.listAccounts(day);
        const total = cents(accounts.filter((item) => item.is_active).reduce((sum, item) => sum + (item.balance ?? 0), 0));
        return { success: true, date: day, today: todayIn(now()), accounts, total };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: AccountBody }>(
    '/finance/create_account',
    { config: WRITE_RATE_LIMIT, schema: { body: accountBody } },
    async (request, reply) => {
      try {
        const accountId = await repo.createAccount(toInput(request.body), request.sessionUserId!);
        return { success: true, id: accountId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: AccountBody & { id: number } }>(
    '/finance/update_account',
    { config: WRITE_RATE_LIMIT, schema: { body: { ...accountBody, required: [...accountBody.required, 'id'] } } },
    async (request, reply) => {
      try {
        const updated = await repo.updateAccount(request.body.id, toInput(request.body), request.sessionUserId!);
        if (!updated) return reply.code(404).send({ success: false, message: 'Conta não encontrada.' });
        return { success: true, id: request.body.id };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { account_id?: number | null; start_date: string; end_date: string } }>(
    '/finance/get_statement',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['start_date', 'end_date'],
          properties: { account_id: { anyOf: [{ type: 'null' }, id] }, start_date: date, end_date: date },
        },
      },
    },
    async (request, reply) => {
      const { account_id: accountId = null, start_date: startDate, end_date: endDate } = request.body;
      if (startDate > endDate) return bad(reply, 'Período inválido.');
      try {
        return { success: true, ...(await repo.statement({ accountId, startDate, endDate })) };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{
    Body: { account_id: number; transaction_type: 'in' | 'out'; amount: number; date: string; category: string; description?: string | null };
  }>(
    '/finance/create_movement',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['account_id', 'transaction_type', 'amount', 'date', 'category'],
          properties: {
            account_id: id,
            transaction_type: { type: 'string', enum: ['in', 'out'] },
            amount: money,
            date,
            category: text(60),
            description: optionalText(300),
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (body.date > todayIn(now())) return bad(reply, 'Lançamento com data futura ainda não é aceito.');
      try {
        const check = await checkAccount(body.account_id, body.date);
        if (check.error) return bad(reply, check.error);
        const movementId = await repo.createMovement(
          {
            account_id: body.account_id,
            transaction_type: body.transaction_type,
            amount: cents(body.amount),
            date: body.date,
            category: body.category.trim(),
            description: trimOrNull(body.description),
          },
          request.sessionUserId!,
        );
        return { success: true, id: movementId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { from_account_id: number; to_account_id: number; amount: number; date: string; description?: string | null } }>(
    '/finance/create_transfer',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['from_account_id', 'to_account_id', 'amount', 'date'],
          properties: { from_account_id: id, to_account_id: id, amount: money, date, description: optionalText(300) },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (body.from_account_id === body.to_account_id) return bad(reply, 'Escolha duas contas diferentes.');
      if (body.date > todayIn(now())) return bad(reply, 'Transferência com data futura ainda não é aceita.');
      try {
        for (const accountId of [body.from_account_id, body.to_account_id]) {
          const check = await checkAccount(accountId, body.date);
          if (check.error) return bad(reply, check.error);
        }
        const transferId = await repo.createTransfer(
          {
            from_account_id: body.from_account_id,
            to_account_id: body.to_account_id,
            amount: cents(body.amount),
            date: body.date,
            description: trimOrNull(body.description),
          },
          request.sessionUserId!,
        );
        return { success: true, transfer_id: transferId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/delete_transaction',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const result = await repo.deleteTransaction(request.body.id, request.sessionUserId!);
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Movimentação não encontrada.' });
        if (result === 'linked') {
          return bad(reply, 'Esta movimentação veio de outra tela (pagamento a parceiro ou de despesa). Desfaça por lá.');
        }
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
