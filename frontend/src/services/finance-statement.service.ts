import { financePost as post } from './finance-accounts.service';

// Importação de extrato e conciliação (RN-14, RN-15).

export type LineAction = 'existing' | 'sale' | 'transfer' | 'external_transfer' | 'withdrawal' | 'expense' | 'other' | 'ignore';
export type LineStatus = 'pending' | 'posted' | 'ignored';

export interface StatementSale {
  paymentId: number;
  saleOrderId: number;
  total: number;
  at: string;
  clientName: string | null;
  method: string | null;
}

export interface StatementTransaction {
  id: number;
  accountId: number;
  type: 'in' | 'out';
  amount: number;
  occurredAt: string;
  label: string;
}

export interface StatementExpense {
  id: number;
  description: string;
  counterparty: string | null;
  remaining: number;
  dueDate: string;
}

export interface Suggestion {
  action: LineAction;
  selected: boolean;
  reason: string;
  transactionId: number | null;
  paymentId: number | null;
  counterpartLineId: number | null;
  expenseId: number | null;
  category: string | null;
  sales: StatementSale[];
  transactions: StatementTransaction[];
  expenses: StatementExpense[];
}

export interface BankLine {
  id: number;
  accountId: number;
  postedAt: string;
  /** "2026-11-07" em Brasília. */
  date: string;
  hasTime: boolean;
  amount: number;
  description: string;
  memo: string | null;
  balanceAfter: number | null;
  status: LineStatus;
  action: LineAction | null;
  counterpartLineId: number | null;
  resultLabel: string | null;
  resultCategory: string | null;
  saleOrderId: number | null;
  decidedByEmail: string | null;
  suggestion: Suggestion | null;
}

export interface ReconciliationAccount {
  accountId: number;
  name: string;
  isActive: boolean;
  openingDate: string;
  openingBalance: number;
  pending: number;
  posted: number;
  ignored: number;
  firstDay: string | null;
  lastDay: string | null;
  beforeOpening: number;
  bankBalance: number | null;
  bankBalanceDay: string | null;
  bankOpeningBalance: number | null;
  bankOpeningDay: string | null;
}

export interface ApplyItem {
  lineId: number;
  action: LineAction;
  transactionId?: number | null;
  paymentId?: number | null;
  counterpartLineId?: number | null;
  expenseId?: number | null;
  category?: string | null;
}

const n = (value: unknown) => Number(value ?? 0) || 0;
const nOrNull = (value: unknown) => (value === null || value === undefined ? null : n(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));

const toSale = (row: Record<string, unknown>): StatementSale => ({
  paymentId: n(row.payment_id),
  saleOrderId: n(row.sale_order_id),
  total: n(row.total),
  at: String(row.at ?? ''),
  clientName: textOrNull(row.client_name),
  method: textOrNull(row.method)
});
const toTransaction = (row: Record<string, unknown>): StatementTransaction => ({
  id: n(row.id),
  accountId: n(row.account_id),
  type: row.transaction_type === 'in' ? 'in' : 'out',
  amount: n(row.amount),
  occurredAt: String(row.occurred_at ?? ''),
  label: String(row.label ?? '')
});
const toExpense = (row: Record<string, unknown>): StatementExpense => ({
  id: n(row.id),
  description: String(row.description ?? ''),
  counterparty: textOrNull(row.counterparty),
  remaining: n(row.remaining),
  dueDate: String(row.due_date ?? '')
});

const toSuggestion = (row: Record<string, unknown> | null): Suggestion | null =>
  row
    ? {
        action: String(row.action) as LineAction,
        selected: row.selected === true,
        reason: String(row.reason ?? ''),
        transactionId: nOrNull(row.transaction_id),
        paymentId: nOrNull(row.payment_id),
        counterpartLineId: nOrNull(row.counterpart_line_id),
        expenseId: nOrNull(row.expense_id),
        category: textOrNull(row.category),
        sales: rows(row.sales).map(toSale),
        transactions: rows(row.transactions).map(toTransaction),
        expenses: rows(row.expenses).map(toExpense)
      }
    : null;

/** Linha "crua" (das opções) → só o que a tela usa para a outra ponta. */
export interface LineBrief {
  id: number;
  accountId: number;
  postedAt: string;
  amount: number;
  description: string;
}
const toBrief = (row: Record<string, unknown>): LineBrief => ({
  id: n(row.id),
  accountId: n(row.account_id),
  postedAt: String(row.posted_at ?? ''),
  amount: n(row.amount),
  description: String(row.description ?? '')
});

export const getReconciliation = async (params: { accountId: number | null; status: LineStatus }) => {
  const data = await post('/finance/get_reconciliation', { account_id: params.accountId, status: params.status }, 'Falha ao carregar a conciliação.');
  return {
    accounts: rows(data?.accounts).map(
      (row): ReconciliationAccount => ({
        accountId: n(row.account_id),
        name: String(row.name ?? ''),
        isActive: row.is_active !== false,
        openingDate: String(row.opening_date ?? ''),
        openingBalance: n(row.opening_balance),
        pending: n(row.pending),
        posted: n(row.posted),
        ignored: n(row.ignored),
        firstDay: textOrNull(row.first_day),
        lastDay: textOrNull(row.last_day),
        beforeOpening: n(row.before_opening),
        bankBalance: nOrNull(row.bank_balance),
        bankBalanceDay: textOrNull(row.bank_balance_day),
        bankOpeningBalance: nOrNull(row.bank_opening_balance),
        bankOpeningDay: textOrNull(row.bank_opening_day)
      })
    ),
    lines: rows(data?.lines).map(
      (row): BankLine => ({
        id: n(row.id),
        accountId: n(row.account_id),
        postedAt: String(row.posted_at ?? ''),
        date: String(row.date ?? ''),
        hasTime: row.has_time === true,
        amount: n(row.amount),
        description: String(row.description ?? ''),
        memo: textOrNull(row.memo),
        balanceAfter: nOrNull(row.balance_after),
        status: String(row.status ?? 'pending') as LineStatus,
        action: textOrNull(row.action) as LineAction | null,
        counterpartLineId: nOrNull(row.counterpart_line_id),
        resultLabel: textOrNull(row.result_label),
        resultCategory: textOrNull(row.result_category),
        saleOrderId: nOrNull(row.sale_order_id),
        decidedByEmail: textOrNull(row.decided_by_email),
        suggestion: toSuggestion((row.suggestion as Record<string, unknown> | null) ?? null)
      })
    )
  };
};

export const getLineOptions = async (lineId: number, query: string | null) => {
  const data = await post('/finance/get_statement_line_options', { line_id: lineId, query }, 'Falha ao buscar as opções.');
  return {
    sales: rows(data?.sales).map(toSale),
    transactions: rows(data?.transactions).map(toTransaction),
    expenses: rows(data?.expenses).map(toExpense),
    lines: rows(data?.lines).map(toBrief)
  };
};

/** Arquivo → base64 (sem o prefixo data:). */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });

export const MAX_STATEMENT_MB = 2;

export const importStatement = async (accountId: number, file: File) => {
  if (file.size > MAX_STATEMENT_MB * 1024 * 1024) throw new Error(`${file.name} passa de ${MAX_STATEMENT_MB} MB.`);
  const data = await post(
    '/finance/import_statement',
    { account_id: accountId, file_name: file.name, content_base64: await toBase64(file) },
    `Falha ao importar ${file.name}.`
  );
  return { total: n(data?.lines_total), added: n(data?.lines_new), periodStart: String(data?.period_start ?? ''), periodEnd: String(data?.period_end ?? '') };
};

export const applyLines = async (items: ApplyItem[]) => {
  const data = await post(
    '/finance/apply_statement_lines',
    {
      items: items.map((item) => ({
        line_id: item.lineId,
        action: item.action,
        ...(item.transactionId ? { transaction_id: item.transactionId } : {}),
        ...(item.paymentId ? { payment_id: item.paymentId } : {}),
        ...(item.counterpartLineId ? { counterpart_line_id: item.counterpartLineId } : {}),
        ...(item.expenseId ? { expense_id: item.expenseId } : {}),
        ...(item.category ? { category: item.category } : {})
      }))
    },
    'Falha ao lançar as linhas.'
  );
  return {
    applied: n(data?.applied),
    failed: rows(data?.results)
      .filter((row) => row.ok !== true)
      .map((row) => ({ lineId: n(row.line_id), message: String(row.message ?? 'Não foi possível lançar.') }))
  };
};

export const undoLine = async (lineId: number) => {
  await post('/finance/undo_statement_line', { line_id: lineId }, 'Falha ao desfazer.');
};
