import { financePost as post } from './finance-accounts.service';
import type { CustomCategory, ExpenseCategory, ExpenseStatus, RecurrenceKind } from '@/pages/finance/expenses';

export interface PaymentAccount {
  id: number;
  name: string;
  isActive: boolean;
  isCentral: boolean;
  openingDate: string;
}

export interface Expense {
  /** expense = lançada; partner = pagamento em dinheiro a parceiro (só leitura). */
  source: 'expense' | 'partner';
  id: number;
  description: string;
  category: ExpenseCategory;
  /** Categoria cadastrada em Parâmetros (o grupo fica em category). */
  subcategoryId: number | null;
  amount: number;
  /** "2026-11" */
  competenceMonth: string;
  dueDate: string;
  counterparty: string | null;
  accountId: number | null;
  accountName: string | null;
  costType: 'fixed' | 'variable';
  isAcquisitionCost: boolean;
  notes: string | null;
  recurrenceId: number | null;
  recurrenceSeq: number | null;
  recurrenceKind: RecurrenceKind | null;
  recurrenceTotal: number | null;
  isEstimate: boolean;
  paidAmount: number;
  lastPaidOn: string | null;
  attachmentsCount: number;
  partnerId: number | null;
  /** Saída gerada pelo pagamento de uma compra: só se altera pela tela de Compras. */
  purchaseOrderId: number | null;
  createdByEmail: string | null;
  status: ExpenseStatus;
}

export interface ExpensePayment {
  transactionId: number;
  date: string;
  amount: number;
  accountName: string;
  userEmail: string | null;
}

export interface ExpenseAttachment {
  id: number;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  userEmail: string | null;
}

export interface ExpenseInput {
  id?: number;
  description: string;
  category: ExpenseCategory;
  subcategoryId: number | null;
  amount: number;
  competenceMonth: string;
  dueDate: string;
  counterparty: string | null;
  accountId: number | null;
  costType: 'fixed' | 'variable';
  isAcquisitionCost: boolean;
  notes: string | null;
}

export interface Recurrence {
  id: number;
  description: string;
  category: ExpenseCategory;
  subcategoryId: number | null;
  kind: RecurrenceKind;
  amount: number;
  dueDay: number;
  intervalMonths: number;
  startMonth: string;
  installments: number | null;
  endMonth: string | null;
  counterparty: string | null;
  accountId: number | null;
  accountName: string | null;
  costType: 'fixed' | 'variable';
  isAcquisitionCost: boolean;
  notes: string | null;
  isActive: boolean;
  openCount: number;
  paidCount: number;
  nextDueDate: string | null;
}

export type RecurrenceInput = Omit<Recurrence, 'id' | 'accountName' | 'isActive' | 'openCount' | 'paidCount' | 'nextDueDate'> & { id?: number };

export interface BudgetLine {
  category: ExpenseCategory;
  budgeted: number | null;
  realized: number;
  committed: number;
  balance: number | null;
  executionPct: number | null;
  overBudget: boolean;
  overWithCommitted: boolean;
}

export interface Budget {
  month: string;
  currentMonth: string;
  lines: BudgetLine[];
  totals: Omit<BudgetLine, 'category'>;
  previous: Partial<Record<ExpenseCategory, number>>;
}

const n = (value: unknown) => Number(value ?? 0) || 0;
const nOrNull = (value: unknown) => (value === null || value === undefined ? null : n(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));

const toAccount = (row: Record<string, unknown>): PaymentAccount => ({
  id: n(row.id),
  name: String(row.name ?? ''),
  isActive: row.is_active !== false,
  isCentral: row.is_central === true,
  openingDate: String(row.opening_date ?? '')
});

const toExpense = (row: Record<string, unknown>): Expense => ({
  source: row.source === 'partner' ? 'partner' : 'expense',
  id: n(row.id),
  description: String(row.description ?? ''),
  category: String(row.category ?? 'administrative') as ExpenseCategory,
  subcategoryId: nOrNull(row.subcategory_id),
  amount: n(row.amount),
  competenceMonth: String(row.competence_month ?? ''),
  dueDate: String(row.due_date ?? ''),
  counterparty: textOrNull(row.counterparty),
  accountId: nOrNull(row.account_id),
  accountName: textOrNull(row.account_name),
  costType: row.cost_type === 'fixed' ? 'fixed' : 'variable',
  isAcquisitionCost: row.is_acquisition_cost === true,
  notes: textOrNull(row.notes),
  recurrenceId: nOrNull(row.recurrence_id),
  recurrenceSeq: nOrNull(row.recurrence_seq),
  recurrenceKind: (textOrNull(row.recurrence_kind) as RecurrenceKind | null) ?? null,
  recurrenceTotal: nOrNull(row.recurrence_total),
  isEstimate: row.is_estimate === true,
  paidAmount: n(row.paid_amount),
  lastPaidOn: textOrNull(row.last_paid_on),
  attachmentsCount: n(row.attachments_count),
  partnerId: nOrNull(row.partner_id),
  purchaseOrderId: nOrNull(row.purchase_order_id),
  createdByEmail: textOrNull(row.created_by_email),
  status: row.status === 'paid' ? 'paid' : row.status === 'overdue' ? 'overdue' : 'open'
});

export const getExpenses = async (startDate: string, endDate: string) => {
  const data = await post('/finance/list_expenses', { start_date: startDate, end_date: endDate }, 'Falha ao carregar as despesas.');
  return {
    today: String(data?.today ?? ''),
    expenses: rows(data?.expenses).map(toExpense),
    accounts: rows(data?.accounts).map(toAccount)
  };
};

export const getExpense = async (id: number) => {
  const data = await post('/finance/get_expense', { id }, 'Falha ao carregar a despesa.');
  return {
    expense: toExpense((data?.expense ?? {}) as Record<string, unknown>),
    payments: rows(data?.payments).map(
      (row): ExpensePayment => ({
        transactionId: n(row.transaction_id),
        date: String(row.date ?? ''),
        amount: n(row.amount),
        accountName: String(row.account_name ?? ''),
        userEmail: textOrNull(row.user_email)
      })
    ),
    attachments: rows(data?.attachments).map(
      (row): ExpenseAttachment => ({
        id: n(row.id),
        fileName: String(row.file_name ?? ''),
        contentType: String(row.content_type ?? ''),
        sizeBytes: n(row.size_bytes),
        createdAt: String(row.created_at ?? ''),
        userEmail: textOrNull(row.user_email)
      })
    )
  };
};

const expenseBody = (input: ExpenseInput) => ({
  ...(input.id ? { id: input.id } : {}),
  description: input.description,
  category: input.category,
  subcategory_id: input.subcategoryId,
  amount: input.amount,
  competence_month: input.competenceMonth,
  due_date: input.dueDate,
  counterparty: input.counterparty,
  account_id: input.accountId,
  cost_type: input.costType,
  is_acquisition_cost: input.isAcquisitionCost,
  notes: input.notes
});

/** payment: já paga no lançamento (valor todo, na conta e data informadas). Devolve o id. */
export const saveExpense = async (input: ExpenseInput, payment?: { accountId: number; date: string } | null) => {
  const data = input.id
    ? await post('/finance/update_expense', expenseBody(input), 'Falha ao salvar a despesa.')
    : await post(
        '/finance/create_expense',
        { ...expenseBody(input), payment: payment ? { account_id: payment.accountId, date: payment.date } : null },
        'Falha ao lançar a despesa.'
      );
  return n(data?.id);
};

export const deleteExpense = async (id: number) => {
  await post('/finance/delete_expense', { id }, 'Falha ao remover a despesa.');
};

export const payExpense = async (input: { expenseId: number; accountId: number; amount: number; date: string }) => {
  await post(
    '/finance/pay_expense',
    { expense_id: input.expenseId, account_id: input.accountId, amount: input.amount, date: input.date },
    'Falha ao registrar o pagamento.'
  );
};

export const undoExpensePayment = async (transactionId: number) => {
  await post('/finance/undo_expense_payment', { transaction_id: transactionId }, 'Falha ao desfazer o pagamento.');
};

/** Arquivo → base64 (sem o prefixo data:). */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });

export const MAX_ATTACHMENT_MB = 5;

export const uploadAttachment = async (expenseId: number, file: File) => {
  if (file.size > MAX_ATTACHMENT_MB * 1024 * 1024) throw new Error(`${file.name} passa de ${MAX_ATTACHMENT_MB} MB.`);
  const contentType = file.type || (file.name.toLowerCase().endsWith('.xml') ? 'application/xml' : 'application/octet-stream');
  await post(
    '/finance/upload_expense_attachment',
    { expense_id: expenseId, file_name: file.name, content_type: contentType, content_base64: await toBase64(file) },
    `Falha ao enviar ${file.name}.`
  );
};

export const downloadAttachment = async (id: number) => {
  const data = await post('/finance/download_expense_attachment', { id }, 'Falha ao baixar o anexo.');
  const bytes = Uint8Array.from(atob(String(data?.content_base64 ?? '')), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: String(data?.content_type ?? 'application/octet-stream') }));
  const link = document.createElement('a');
  link.href = url;
  link.download = String(data?.file_name ?? 'anexo');
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

export const deleteAttachment = async (id: number) => {
  await post('/finance/delete_expense_attachment', { id }, 'Falha ao remover o anexo.');
};

export const getRecurrences = async () => {
  const data = await post('/finance/list_recurrences', {}, 'Falha ao carregar as recorrências.');
  return {
    today: String(data?.today ?? ''),
    accounts: rows(data?.accounts).map(toAccount),
    recurrences: rows(data?.recurrences).map(
      (row): Recurrence => ({
        id: n(row.id),
        description: String(row.description ?? ''),
        category: String(row.category ?? 'administrative') as ExpenseCategory,
        subcategoryId: nOrNull(row.subcategory_id),
        kind: String(row.kind ?? 'monthly') as RecurrenceKind,
        amount: n(row.amount),
        dueDay: n(row.due_day),
        intervalMonths: n(row.interval_months) || 1,
        startMonth: String(row.start_month ?? ''),
        installments: nOrNull(row.installments),
        endMonth: textOrNull(row.end_month),
        counterparty: textOrNull(row.counterparty),
        accountId: nOrNull(row.account_id),
        accountName: textOrNull(row.account_name),
        costType: row.cost_type === 'variable' ? 'variable' : 'fixed',
        isAcquisitionCost: row.is_acquisition_cost === true,
        notes: textOrNull(row.notes),
        isActive: row.is_active !== false,
        openCount: n(row.open_count),
        paidCount: n(row.paid_count),
        nextDueDate: textOrNull(row.next_due_date)
      })
    )
  };
};

export const saveRecurrence = async (input: RecurrenceInput) => {
  await post(
    input.id ? '/finance/update_recurrence' : '/finance/create_recurrence',
    {
      ...(input.id ? { id: input.id } : {}),
      description: input.description,
      category: input.category,
      subcategory_id: input.subcategoryId,
      kind: input.kind,
      amount: input.amount,
      due_day: input.dueDay,
      interval_months: input.intervalMonths,
      start_month: input.startMonth,
      installments: input.installments,
      end_month: input.endMonth,
      counterparty: input.counterparty,
      account_id: input.accountId,
      cost_type: input.costType,
      is_acquisition_cost: input.isAcquisitionCost,
      notes: input.notes
    },
    'Falha ao salvar a recorrência.'
  );
};

export const endRecurrence = async (id: number) => {
  const data = await post('/finance/end_recurrence', { id }, 'Falha ao encerrar a recorrência.');
  return n(data?.removed);
};

const toBudgetLine = (row: Record<string, unknown>) => ({
  budgeted: nOrNull(row.budgeted),
  realized: n(row.realized),
  committed: n(row.committed),
  balance: nOrNull(row.balance),
  executionPct: nOrNull(row.execution_pct),
  overBudget: row.over_budget === true,
  overWithCommitted: row.over_with_committed === true
});

export const getBudget = async (month?: string): Promise<Budget> => {
  const data = await post('/finance/get_budget', month ? { month } : {}, 'Falha ao carregar o orçamento.');
  return {
    month: String(data?.month ?? ''),
    currentMonth: String(data?.current_month ?? ''),
    lines: rows(data?.lines).map((row) => ({ category: String(row.category) as ExpenseCategory, ...toBudgetLine(row) })),
    totals: toBudgetLine((data?.totals ?? {}) as Record<string, unknown>),
    previous: (data?.previous ?? {}) as Budget['previous']
  };
};

export const saveBudget = async (month: string, items: Array<{ category: ExpenseCategory; amount: number | null }>) => {
  await post('/finance/save_budget', { month, items }, 'Falha ao salvar o orçamento.');
};

export const getExpenseAlerts = async () => {
  const data = await post('/finance/get_expense_alerts', {}, 'Falha ao carregar as despesas vencidas.');
  const overdue = (data?.overdue ?? {}) as Record<string, unknown>;
  return { overdue: { count: n(overdue.count), total: n(overdue.total) } };
};

// ─── Categorias cadastradas (Parâmetros > Despesas > Categorias) ──────────────

export const getExpenseCategories = async (): Promise<CustomCategory[]> => {
  const data = await post('/finance/list_expense_categories', {}, 'Falha ao carregar as categorias.');
  return rows(data?.categories).map((row) => ({
    id: n(row.id),
    name: String(row.name ?? ''),
    group: String(row.group_key ?? 'administrative') as ExpenseCategory,
    isActive: row.is_active !== false,
    usageCount: n(row.usage_count)
  }));
};

export const saveExpenseCategory = async (input: { id?: number; name: string; group: ExpenseCategory; isActive: boolean }) => {
  await post(
    input.id ? '/finance/update_expense_category' : '/finance/create_expense_category',
    input.id
      ? { id: input.id, name: input.name, group_key: input.group, is_active: input.isActive }
      : { name: input.name, group_key: input.group },
    'Falha ao salvar a categoria.'
  );
};

export const deleteExpenseCategory = async (id: number) => {
  await post('/finance/delete_expense_category', { id }, 'Falha ao excluir a categoria.');
};
