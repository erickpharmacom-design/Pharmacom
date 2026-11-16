import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { date, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import { buildBudget, EXPENSE_CATEGORIES, expenseStatus, RECURRENCE_KINDS, type ExpenseCategory } from './expenses.js';
import type { ExpenseInput, ExpensesRepository, RecurrenceInput } from './expenses.repository.js';

/** Nomes das categorias fixas: uma categoria cadastrada não pode repetir nenhum. */
const FIXED_CATEGORY_NAMES = ['marketing', 'comercial', 'operacional', 'administrativo', 'impostos', 'financeiro', 'compra de estoque', 'retirada de sócios'];

export interface ExpensesRoutesOptions {
  repo: ExpensesRepository;
  clientId: string;
  sessions: SessionValidator;
  /** A DRE lê do cache e soma as despesas da competência. */
  cache?: TtlCache;
  /** Relógio (testes fixam o dia de hoje). */
  now?: () => Date;
}

const todayIn = (now: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

const cents = (value: number) => Math.round(value * 100) / 100;
const br = (iso: string) => iso.split('-').reverse().join('/');
const text = (max: number) => ({ type: 'string', minLength: 1, maxLength: max });
const optionalText = (max: number) => ({ anyOf: [{ type: 'null' }, { type: 'string', maxLength: max }] });
const id = { type: 'integer', minimum: 1 };
const optionalId = { anyOf: [{ type: 'null' }, id] };
const money = { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000_000 };
const month = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' };
const optionalMonth = { anyOf: [{ type: 'null' }, month] };
const category = { type: 'string', enum: [...EXPENSE_CATEGORIES] };
/** Categoria cadastrada (opcional): define o grupo da despesa. */
const subcategoryId = optionalId;
const costType = { type: 'string', enum: ['fixed', 'variable'] };
const trimOrNull = (value: string | null | undefined) => value?.trim() || null;

/** Anexo: até 5 MB por arquivo, 10 por despesa; nota, comprovante, foto ou XML da nota. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const ATTACHMENT_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif|gif)|text\/xml|application\/xml)$/;

const expenseProperties = {
  description: text(120),
  category,
  subcategory_id: subcategoryId,
  amount: money,
  competence_month: month,
  due_date: date,
  counterparty: optionalText(120),
  account_id: optionalId,
  cost_type: costType,
  is_acquisition_cost: { type: 'boolean' },
  notes: optionalText(500),
};
const expenseRequired = ['description', 'category', 'amount', 'competence_month', 'due_date', 'cost_type'];

type ExpenseBody = Omit<ExpenseInput, 'counterparty' | 'account_id' | 'notes' | 'is_acquisition_cost' | 'subcategory_id'> & {
  subcategory_id?: number | null;
  counterparty?: string | null;
  account_id?: number | null;
  notes?: string | null;
  is_acquisition_cost?: boolean;
};

type RecurrenceBody = Omit<RecurrenceInput, 'counterparty' | 'account_id' | 'notes' | 'is_acquisition_cost' | 'installments' | 'end_month' | 'interval_months' | 'subcategory_id'> & {
  subcategory_id?: number | null;
  counterparty?: string | null;
  account_id?: number | null;
  notes?: string | null;
  is_acquisition_cost?: boolean;
  installments?: number | null;
  end_month?: string | null;
  interval_months?: number | null;
};

const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ success: false, message });

// Despesas, recorrências e orçamento (áreas "Despesas" e "Orçamento"; o guard confere a ação).
export const expensesRoutes: FastifyPluginAsync<ExpensesRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache, now = () => new Date() },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('preValidation', requireSession(sessions));
  // Toda gravação que deu certo muda a DRE da competência (RN-70).
  app.addHook('onResponse', async (request, reply) => {
    if (reply.statusCode < 300 && !/\/(list|get|download)_/.test(request.url)) cache?.invalidate('income-statement:');
  });

  const today = () => todayIn(now());
  /** Recorrências sem fim renovam o horizonte a cada consulta. */
  const refreshRecurrences = () => repo.ensureRecurrences(today().slice(0, 7));

  // Custo de aquisição só existe em Marketing (RN-42): resolveCategory confere depois de definir o grupo.
  const toExpense = (body: ExpenseBody): ExpenseInput => ({
    description: body.description.trim(),
    category: body.category,
    subcategory_id: body.subcategory_id ?? null,
    amount: cents(body.amount),
    competence_month: body.competence_month,
    due_date: body.due_date,
    counterparty: trimOrNull(body.counterparty),
    account_id: body.account_id ?? null,
    cost_type: body.cost_type,
    is_acquisition_cost: body.is_acquisition_cost ?? false,
    notes: trimOrNull(body.notes),
  });

  const toRecurrence = (body: RecurrenceBody): RecurrenceInput => ({
    description: body.description.trim(),
    category: body.category,
    subcategory_id: body.subcategory_id ?? null,
    kind: body.kind,
    amount: cents(body.amount),
    due_day: body.due_day,
    interval_months: body.kind === 'periodic' ? (body.interval_months ?? 12) : 1,
    start_month: body.start_month,
    installments: body.kind === 'installments' ? (body.installments ?? null) : null,
    end_month: body.kind === 'installments' ? null : (body.end_month ?? null),
    counterparty: trimOrNull(body.counterparty),
    account_id: body.account_id ?? null,
    cost_type: body.cost_type,
    is_acquisition_cost: body.is_acquisition_cost ?? false,
    notes: trimOrNull(body.notes),
  });

  /**
   * Categoria cadastrada manda no grupo: a despesa cai no grupo (DRE) da categoria escolhida.
   * Desativada só vale ao editar (despesa antiga continua podendo ser salva); devolve a mensagem do problema.
   */
  const resolveCategory = async (
    input: { category: ExpenseCategory; subcategory_id: number | null; is_acquisition_cost: boolean },
    allowInactive: boolean,
  ) => {
    if (input.subcategory_id !== null) {
      const found = (await repo.listCategories()).find((item) => item.id === input.subcategory_id);
      if (!found) return 'Categoria não encontrada.';
      if (!found.is_active && !allowInactive) return `A categoria ${found.name} está desativada.`;
      input.category = found.group_key;
    }
    input.is_acquisition_cost = input.category === 'marketing' && input.is_acquisition_cost;
    return null;
  };

  /** Conta ativa e já aberta na data do pagamento; senão a mensagem do problema. */
  const checkPaymentAccount = async (accountId: number, day: string) => {
    const account = (await repo.paymentAccounts()).find((item) => item.id === accountId);
    if (!account) return 'Conta não encontrada.';
    if (!account.is_active) return `A conta ${account.name} está desativada.`;
    if (day < account.opening_date) return `A conta ${account.name} começa em ${br(account.opening_date)}. Use uma data a partir da abertura.`;
    return null;
  };

  // ── Despesas ────────────────────────────────────────────────────────────────

  app.post<{ Body: { start_date: string; end_date: string } }>(
    '/finance/list_expenses',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['start_date', 'end_date'], properties: { start_date: date, end_date: date } } },
    },
    async (request, reply) => {
      const { start_date: startDate, end_date: endDate } = request.body;
      if (startDate > endDate) return bad(reply, 'Período inválido.');
      const day = today();
      try {
        await refreshRecurrences();
        const [rows, accounts] = await Promise.all([repo.listExpenses({ startDate, endDate, today: day }), repo.paymentAccounts()]);
        const expenses = rows.map((row) => ({ ...row, status: expenseStatus(row.amount, row.paid_amount, row.due_date, day) }));
        return { success: true, today: day, expenses, accounts };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/get_expense',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const detail = await repo.getExpense(request.body.id);
        if (!detail) return reply.code(404).send({ success: false, message: 'Despesa não encontrada.' });
        const { expense } = detail;
        return { success: true, ...detail, expense: { ...expense, status: expenseStatus(expense.amount, expense.paid_amount, expense.due_date, today()) } };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // Já paga no lançamento (o dia a dia da Gabriela): payment cria a baixa junto.
  app.post<{ Body: ExpenseBody & { payment?: { account_id: number; date: string } | null } }>(
    '/finance/create_expense',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: expenseRequired,
          properties: {
            ...expenseProperties,
            payment: {
              anyOf: [
                { type: 'null' },
                { type: 'object', required: ['account_id', 'date'], properties: { account_id: id, date } },
              ],
            },
          },
        },
      },
    },
    async (request, reply) => {
      const input = toExpense(request.body);
      const payment = request.body.payment ?? null;
      try {
        const categoryProblem = await resolveCategory(input, false);
        if (categoryProblem) return bad(reply, categoryProblem);
        if (payment) {
          if (payment.date > today()) return bad(reply, 'Pagamento com data futura ainda não é aceito.');
          const problem = await checkPaymentAccount(payment.account_id, payment.date);
          if (problem) return bad(reply, problem);
        }
        const expenseId = await repo.createExpense(input, request.sessionUserId!);
        if (payment) {
          await repo.payExpense({ expense_id: expenseId, account_id: payment.account_id, amount: input.amount, date: payment.date }, request.sessionUserId!);
        }
        return { success: true, id: expenseId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: ExpenseBody & { id: number } }>(
    '/finance/update_expense',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: [...expenseRequired, 'id'], properties: { ...expenseProperties, id } } },
    },
    async (request, reply) => {
      try {
        const input = toExpense(request.body);
        const categoryProblem = await resolveCategory(input, true);
        if (categoryProblem) return bad(reply, categoryProblem);
        const result = await repo.updateExpense(request.body.id, input, request.sessionUserId!);
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Despesa não encontrada.' });
        if (result === 'below_paid') return bad(reply, 'O valor não pode ficar menor que o já pago. Desfaça um pagamento antes.');
        if (result === 'from_purchase') return bad(reply, 'Esta saída foi gerada por uma compra. Altere ou desfaça pela tela de Compras.');
        return { success: true, id: request.body.id };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/delete_expense',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const result = await repo.deleteExpense(request.body.id, request.sessionUserId!);
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Despesa não encontrada.' });
        if (result === 'has_payments') return bad(reply, 'Esta despesa tem pagamento. Desfaça os pagamentos antes de remover.');
        if (result === 'from_purchase') return bad(reply, 'Esta saída foi gerada por uma compra. Altere ou desfaça pela tela de Compras.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // RN-43: baixa com data, conta e valor; parcial permitido, nunca acima do que falta.
  app.post<{ Body: { expense_id: number; account_id: number; amount: number; date: string } }>(
    '/finance/pay_expense',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['expense_id', 'account_id', 'amount', 'date'],
          properties: { expense_id: id, account_id: id, amount: money, date },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (body.date > today()) return bad(reply, 'Pagamento com data futura ainda não é aceito.');
      try {
        const detail = await repo.getExpense(body.expense_id);
        if (!detail) return reply.code(404).send({ success: false, message: 'Despesa não encontrada.' });
        const remaining = cents(detail.expense.amount - detail.expense.paid_amount);
        if (remaining <= 0) return bad(reply, 'Esta despesa já está paga.');
        const amount = cents(body.amount);
        if (amount > remaining) return bad(reply, `Falta pagar ${remaining.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Informe até esse valor.`);
        const problem = await checkPaymentAccount(body.account_id, body.date);
        if (problem) return bad(reply, problem);
        const transactionId = await repo.payExpense({ expense_id: body.expense_id, account_id: body.account_id, amount, date: body.date }, request.sessionUserId!);
        return { success: true, transaction_id: transactionId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { transaction_id: number } }>(
    '/finance/undo_expense_payment',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['transaction_id'], properties: { transaction_id: id } } } },
    async (request, reply) => {
      try {
        const result = await repo.undoPayment(request.body.transaction_id, request.sessionUserId!);
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Pagamento não encontrado.' });
        if (result === 'from_purchase') return bad(reply, 'Esta saída foi gerada por uma compra. Altere ou desfaça pela tela de Compras.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Anexos ──────────────────────────────────────────────────────────────────

  app.post<{ Body: { expense_id: number; file_name: string; content_type: string; content_base64: string } }>(
    '/finance/upload_expense_attachment',
    {
      config: WRITE_RATE_LIMIT,
      // Base64 aumenta ~4/3: 5 MB de arquivo cabem em ~7 MB de corpo.
      bodyLimit: 7.5 * 1024 * 1024,
      schema: {
        body: {
          type: 'object',
          required: ['expense_id', 'file_name', 'content_type', 'content_base64'],
          properties: {
            expense_id: id,
            file_name: text(160),
            content_type: text(100),
            content_base64: { type: 'string', minLength: 4, maxLength: 7_100_000 },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const contentType = body.content_type.toLowerCase();
      if (!ATTACHMENT_TYPES.test(contentType)) return bad(reply, 'Envie PDF, imagem ou XML da nota.');
      const content = Buffer.from(body.content_base64, 'base64');
      if (!content.length) return bad(reply, 'Arquivo vazio.');
      if (content.length > MAX_ATTACHMENT_BYTES) return bad(reply, 'O arquivo passa de 5 MB.');
      try {
        if (!(await repo.getExpense(body.expense_id))) return reply.code(404).send({ success: false, message: 'Despesa não encontrada.' });
        if ((await repo.countAttachments(body.expense_id)) >= MAX_ATTACHMENTS) return bad(reply, `Limite de ${MAX_ATTACHMENTS} anexos por despesa.`);
        const fileName = body.file_name.trim().replace(/[\\/\r\n]+/g, '_');
        const attachmentId = await repo.addAttachment({ expense_id: body.expense_id, file_name: fileName, content_type: contentType, content }, request.sessionUserId!);
        return { success: true, id: attachmentId };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/download_expense_attachment',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const file = await repo.getAttachment(request.body.id);
        if (!file) return reply.code(404).send({ success: false, message: 'Anexo não encontrado.' });
        return { success: true, file_name: file.file_name, content_type: file.content_type, content_base64: file.content.toString('base64') };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/delete_expense_attachment',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        if (!(await repo.deleteAttachment(request.body.id, request.sessionUserId!))) {
          return reply.code(404).send({ success: false, message: 'Anexo não encontrado.' });
        }
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Recorrências ────────────────────────────────────────────────────────────

  const recurrenceProperties = {
    description: text(120),
    category,
    subcategory_id: subcategoryId,
    kind: { type: 'string', enum: [...RECURRENCE_KINDS] },
    amount: money,
    due_day: { type: 'integer', minimum: 1, maximum: 31 },
    interval_months: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 1, maximum: 60 }] },
    start_month: month,
    installments: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 2, maximum: 120 }] },
    end_month: optionalMonth,
    counterparty: optionalText(120),
    account_id: optionalId,
    cost_type: costType,
    is_acquisition_cost: { type: 'boolean' },
    notes: optionalText(500),
  };
  const recurrenceRequired = ['description', 'category', 'kind', 'amount', 'due_day', 'start_month', 'cost_type'];

  const recurrenceProblem = (input: RecurrenceInput) => {
    if (input.kind === 'installments' && !input.installments) return 'Informe o número de parcelas.';
    if (input.end_month && input.end_month < input.start_month) return 'O fim não pode ser antes do início.';
    return null;
  };

  app.post('/finance/list_recurrences', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      await refreshRecurrences();
      const [recurrences, accounts] = await Promise.all([repo.listRecurrences(today()), repo.paymentAccounts()]);
      return { success: true, today: today(), recurrences, accounts };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: RecurrenceBody }>(
    '/finance/create_recurrence',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: recurrenceRequired, properties: recurrenceProperties } } },
    async (request, reply) => {
      const input = toRecurrence(request.body);
      const problem = recurrenceProblem(input);
      if (problem) return bad(reply, problem);
      try {
        const categoryProblem = await resolveCategory(input, false);
        if (categoryProblem) return bad(reply, categoryProblem);
        const recurrenceId = await repo.createRecurrence(input, request.sessionUserId!);
        const created = await refreshRecurrences();
        return { success: true, id: recurrenceId, created };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: RecurrenceBody & { id: number } }>(
    '/finance/update_recurrence',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: [...recurrenceRequired, 'id'], properties: { ...recurrenceProperties, id } } },
    },
    async (request, reply) => {
      const input = toRecurrence(request.body);
      const problem = recurrenceProblem(input);
      if (problem) return bad(reply, problem);
      try {
        const categoryProblem = await resolveCategory(input, true);
        if (categoryProblem) return bad(reply, categoryProblem);
        const result = await repo.updateRecurrence(request.body.id, input, request.sessionUserId!, today());
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Recorrência não encontrada.' });
        if (result === 'below_paid') return bad(reply, 'O novo fim corta lançamentos já pagos. Escolha um fim depois do último pago.');
        await refreshRecurrences();
        return { success: true, id: request.body.id };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/end_recurrence',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const removed = await repo.endRecurrence(request.body.id, request.sessionUserId!, today());
        if (removed === null) return reply.code(404).send({ success: false, message: 'Recorrência não encontrada.' });
        return { success: true, removed };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Categorias cadastradas (Parâmetros > Despesas > Categorias) ─────────────────

  const categoryName = { type: 'string', minLength: 1, maxLength: 60 };
  const categoryNameProblem = (name: string) =>
    FIXED_CATEGORY_NAMES.includes(name.toLowerCase()) ? 'Já existe uma categoria fixa com esse nome.' : null;

  app.post('/finance/list_expense_categories', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      return { success: true, categories: await repo.listCategories() };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  app.post<{ Body: { name: string; group_key: ExpenseCategory } }>(
    '/finance/create_expense_category',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['name', 'group_key'], properties: { name: categoryName, group_key: category } } },
    },
    async (request, reply) => {
      const name = request.body.name.trim();
      if (!name) return bad(reply, 'Informe o nome da categoria.');
      const problem = categoryNameProblem(name);
      if (problem) return bad(reply, problem);
      try {
        const result = await repo.createCategory({ name, group_key: request.body.group_key }, request.sessionUserId!);
        if (result === 'duplicate') return bad(reply, 'Já existe uma categoria com esse nome.');
        return { success: true, id: result.id };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number; name: string; group_key: ExpenseCategory; is_active: boolean } }>(
    '/finance/update_expense_category',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['id', 'name', 'group_key', 'is_active'],
          properties: { id, name: categoryName, group_key: category, is_active: { type: 'boolean' } },
        },
      },
    },
    async (request, reply) => {
      const name = request.body.name.trim();
      if (!name) return bad(reply, 'Informe o nome da categoria.');
      const problem = categoryNameProblem(name);
      if (problem) return bad(reply, problem);
      try {
        const result = await repo.updateCategory(
          request.body.id,
          { name, group_key: request.body.group_key, is_active: request.body.is_active },
          request.sessionUserId!,
        );
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Categoria não encontrada.' });
        if (result === 'duplicate') return bad(reply, 'Já existe uma categoria com esse nome.');
        if (result === 'in_use') return bad(reply, 'Esta categoria já tem despesas lançadas, então o grupo não pode mudar (isso alteraria a DRE). Desative-a e crie outra no grupo certo.');
        return { success: true, id: request.body.id };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { id: number } }>(
    '/finance/delete_expense_category',
    { config: WRITE_RATE_LIMIT, schema: { body: { type: 'object', required: ['id'], properties: { id } } } },
    async (request, reply) => {
      try {
        const result = await repo.deleteCategory(request.body.id, request.sessionUserId!);
        if (result === 'not_found') return reply.code(404).send({ success: false, message: 'Categoria não encontrada.' });
        if (result === 'in_use') return bad(reply, 'Esta categoria tem despesas ou recorrências. Desative em vez de excluir.');
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Alertas (sino) ──────────────────────────────────────────────────────────

  app.post('/finance/get_expense_alerts', { config: READ_RATE_LIMIT }, async (_request, reply) => {
    try {
      await refreshRecurrences();
      return { success: true, overdue: await repo.overdueSummary(today()) };
    } catch (error) {
      return sendDbError(reply, error);
    }
  });

  // ── Orçamento ───────────────────────────────────────────────────────────────

  app.post<{ Body: { month?: string } | undefined }>(
    '/finance/get_budget',
    { config: READ_RATE_LIMIT, schema: { body: { type: 'object', properties: { month } } } },
    async (request, reply) => {
      const day = today();
      const target = request.body?.month ?? day.slice(0, 7);
      try {
        await refreshRecurrences();
        const data = await repo.budget(target, day);
        return { success: true, month: target, current_month: day.slice(0, 7), ...buildBudget(data.rows), previous: data.previous };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { month: string; items: Array<{ category: ExpenseCategory; amount: number | null }> } }>(
    '/finance/save_budget',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['month', 'items'],
          properties: {
            month,
            items: {
              type: 'array',
              minItems: 1,
              maxItems: EXPENSE_CATEGORIES.length,
              items: {
                type: 'object',
                required: ['category', 'amount'],
                properties: { category, amount: { anyOf: [{ type: 'null' }, { type: 'number', minimum: 0, maximum: 1_000_000_000 }] } },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const items = request.body.items.map((item) => ({ category: item.category, amount: item.amount === null ? null : cents(item.amount) }));
      if (new Set(items.map((item) => item.category)).size !== items.length) return bad(reply, 'Categoria repetida.');
      try {
        await repo.saveBudget(request.body.month, items, request.sessionUserId!);
        return { success: true };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );
};
