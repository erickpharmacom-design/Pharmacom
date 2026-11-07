import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import { OWN_NAMES, suggestMatches, type Suggestion } from './statement-match.js';
import { decodeStatement, parseStatement, spDay, StatementParseError } from './statement-parse.js';
import type { ApplyItem, LineStatus, StatementRepository } from './statement.repository.js';

export interface StatementRoutesOptions {
  repo: StatementRepository;
  clientId: string;
  sessions: SessionValidator;
}

/** Extrato de 3 meses da InfinitePay tem ~130 KB; folga para períodos maiores. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 500;

const id = { type: 'integer', minimum: 1 };
const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ success: false, message });

const applyItemSchema = {
  type: 'object',
  required: ['line_id', 'action'],
  properties: {
    line_id: id,
    action: { type: 'string', enum: ['existing', 'sale', 'transfer', 'external_transfer', 'withdrawal', 'expense', 'other', 'ignore'] },
    transaction_id: id,
    payment_id: id,
    counterpart_line_id: id,
    expense_id: id,
    category: { type: 'string', maxLength: 60 },
  },
};

type ApplyBody = { line_id: number; action: ApplyItem['action']; transaction_id?: number; payment_id?: number; counterpart_line_id?: number; expense_id?: number; category?: string };

/** Corpo → item; null se faltou o campo que a ação pede. */
function toItem(body: ApplyBody): ApplyItem | null {
  const { line_id: lineId, action } = body;
  switch (action) {
    case 'existing':
      return body.transaction_id ? { line_id: lineId, action, transaction_id: body.transaction_id } : null;
    case 'sale':
      return body.payment_id ? { line_id: lineId, action, payment_id: body.payment_id } : null;
    case 'transfer':
      return body.counterpart_line_id ? { line_id: lineId, action, counterpart_line_id: body.counterpart_line_id } : null;
    case 'expense':
      return body.expense_id ? { line_id: lineId, action, expense_id: body.expense_id } : null;
    case 'ignore':
      return { line_id: lineId, action };
    default:
      return body.category?.trim() ? { line_id: lineId, action, category: body.category.trim() } : null;
  }
}

// Importação de extrato e conciliação (RN-14, RN-15). Área "Contas e transferências".
export const statementRoutes: FastifyPluginAsync<StatementRoutesOptions> = async (app, { repo, clientId, sessions }) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));

  app.post<{ Body: { account_id: number; file_name: string; content_base64: string } }>(
    '/finance/import_statement',
    {
      config: WRITE_RATE_LIMIT,
      bodyLimit: 3 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['account_id', 'file_name', 'content_base64'],
          properties: {
            account_id: id,
            file_name: { type: 'string', minLength: 1, maxLength: 200 },
            content_base64: { type: 'string', minLength: 4, maxLength: 2_900_000 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const bytes = Buffer.from(body.content_base64, 'base64');
      if (!bytes.length) return bad(reply, 'Arquivo vazio.');
      if (bytes.length > MAX_FILE_BYTES) return bad(reply, 'O arquivo passa de 2 MB. Exporte um período menor.');
      let parsed;
      try {
        parsed = parseStatement(decodeStatement(bytes));
      } catch (error) {
        if (error instanceof StatementParseError) return bad(reply, error.message);
        throw error;
      }
      try {
        if (!(await repo.accountExists(body.account_id))) return reply.code(404).send({ success: false, message: 'Conta não encontrada.' });
        const fileName = body.file_name.trim().replace(/[\\/\r\n]+/g, '_');
        const result = await repo.importStatement({ accountId: body.account_id, fileName, parsed }, request.sessionUserId!);
        return { success: true, ...result, format: parsed.format, period_start: parsed.period_start, period_end: parsed.period_end };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { account_id?: number | null; status?: LineStatus; start_date?: string | null; end_date?: string | null } }>(
    '/finance/get_reconciliation',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            account_id: { anyOf: [{ type: 'null' }, id] },
            status: { type: 'string', enum: ['pending', 'posted', 'ignored'] },
            start_date: { anyOf: [{ type: 'null' }, date] },
            end_date: { anyOf: [{ type: 'null' }, date] },
          },
        },
      },
    },
    async (request, reply) => {
      const { account_id: accountId = null, status = 'pending', start_date: startDate = null, end_date: endDate = null } = request.body ?? {};
      try {
        const [summaries, lines] = await Promise.all([repo.summaries(), repo.listLines({ accountId, status, startDate, endDate })]);
        let suggestions = new Map<number, Suggestion>();
        if (status === 'pending' && lines.length) {
          // As sugestões olham todas as pendentes: a outra ponta de uma transferência pode estar em outra conta.
          const pending = (await repo.pendingLines()).map((line) => ({ ...line, posted_at: new Date(line.posted_at).toISOString() }));
          const days = pending.map((line) => spDay(line.posted_at)).sort();
          const data = await repo.matchData({ startDate: days[0], endDate: days[days.length - 1] });
          const lastDayByAccount = Object.fromEntries(summaries.filter((item) => item.last_day).map((item) => [item.account_id, item.last_day!]));
          suggestions = suggestMatches(pending, data, { ownNames: OWN_NAMES, cardAutoSince: data.cardAutoSince, lastDayByAccount });
        }
        return {
          success: true,
          accounts: summaries,
          lines: lines.map((line) => ({ ...line, posted_at: new Date(line.posted_at).toISOString(), suggestion: suggestions.get(line.id) ?? null })),
        };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { line_id: number; query?: string | null } }>(
    '/finance/get_statement_line_options',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['line_id'],
          properties: { line_id: id, query: { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 80 }] } },
        },
      },
    },
    async (request, reply) => {
      try {
        const options = await repo.options(request.body.line_id, request.body.query ?? null);
        if (!options.line) return reply.code(404).send({ success: false, message: 'Linha do extrato não encontrada.' });
        return { success: true, ...options };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { items: ApplyBody[] } }>(
    '/finance/apply_statement_lines',
    {
      config: WRITE_RATE_LIMIT,
      bodyLimit: 256 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['items'],
          properties: { items: { type: 'array', minItems: 1, maxItems: MAX_ITEMS, items: applyItemSchema } },
        },
      },
    },
    async (request, reply) => {
      const results: Array<{ line_id: number; ok: boolean; message?: string }> = [];
      // A transferência lança as duas pontas: a outra ponta, se também veio marcada, já está feita.
      const done = new Set<number>();
      try {
        for (const body of request.body.items) {
          if (done.has(body.line_id)) {
            results.push({ line_id: body.line_id, ok: true });
            continue;
          }
          const item = toItem(body);
          if (!item) {
            results.push({ line_id: body.line_id, ok: false, message: 'Falta escolher a opção desta linha.' });
            continue;
          }
          const result = await repo.apply(item, request.sessionUserId!);
          results.push(result.ok ? { line_id: body.line_id, ok: true } : { line_id: body.line_id, ok: false, message: result.message });
          if (result.ok) {
            done.add(body.line_id);
            if (item.action === 'transfer') done.add(item.counterpart_line_id);
          }
        }
        const failed = results.filter((item) => !item.ok).length;
        return { success: true, applied: results.length - failed, failed, results };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { line_id: number } }>(
    '/finance/undo_statement_line',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['line_id'], properties: { line_id: id } } } },
    async (request, reply) => {
      try {
        const result = await repo.undo(request.body.line_id, request.sessionUserId!);
        if (!result.ok) return bad(reply, result.message);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
