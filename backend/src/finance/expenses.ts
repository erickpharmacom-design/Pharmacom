// Regras puras de despesas, recorrências e orçamento (RN-40 a RN-48, RN-90 a RN-92).
// Mês = "2026-11"; data = "2026-11-08".

export const EXPENSE_CATEGORIES = [
  'marketing',
  'commercial',
  'operational',
  'administrative',
  'taxes',
  'financial',
  'inventory',
  'owner_withdrawal',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const RECURRENCE_KINDS = ['monthly', 'variable', 'periodic', 'installments'] as const;
export type RecurrenceKind = (typeof RECURRENCE_KINDS)[number];

/** Recorrências sem fim geram até este número de meses depois do mês atual (renovado sozinho). */
export const HORIZON_MONTHS = 6;

const pad = (value: number) => String(value).padStart(2, '0');

/** "2026-11" + 3 → "2027-02". */
export const addMonths = (month: string, count: number) => {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + count;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
};

/** Meses de "from" até "to" (to − from). */
export const monthsBetween = (from: string, to: string) => {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
};

const daysInMonth = (month: string) => {
  const [year, mon] = month.split('-').map(Number);
  return new Date(Date.UTC(year, mon, 0)).getUTCDate();
};

/** Vencimento no mês: dia 31 em fevereiro cai no último dia. */
export const dueDateIn = (month: string, dueDay: number) => `${month}-${pad(Math.min(dueDay, daysInMonth(month)))}`;

export interface RecurrenceSchedule {
  kind: RecurrenceKind;
  start_month: string;
  interval_months: number;
  due_day: number;
  installments: number | null;
  end_month: string | null;
}

/** Intervalo efetivo: periódica usa o informado; as demais são mensais. */
export const intervalOf = (schedule: Pick<RecurrenceSchedule, 'kind' | 'interval_months'>) =>
  schedule.kind === 'periodic' ? schedule.interval_months : 1;

/** Última parcela (1, 2, …) ou null quando não tem fim. */
export const lastSeq = (schedule: RecurrenceSchedule): number | null => {
  if (schedule.kind === 'installments') return schedule.installments;
  if (!schedule.end_month) return null;
  const span = monthsBetween(schedule.start_month, schedule.end_month);
  return span < 0 ? 0 : Math.floor(span / intervalOf(schedule)) + 1;
};

export const occurrenceMonth = (schedule: RecurrenceSchedule, seq: number) =>
  addMonths(schedule.start_month, (seq - 1) * intervalOf(schedule));

/** Data da última parcela (parcelada) ou do último lançamento com fim; null sem fim. */
export const finalDueDate = (schedule: RecurrenceSchedule) => {
  const last = lastSeq(schedule);
  return last ? dueDateIn(occurrenceMonth(schedule, last), schedule.due_day) : null;
};

export interface Occurrence {
  seq: number;
  /** Competência = mês do vencimento. */
  month: string;
  due_date: string;
}

/**
 * Lançamentos que ainda faltam gerar: depois de generatedThrough, até o fim da recorrência.
 * Parcelada gera todas as parcelas de uma vez; sem fim, até HORIZON_MONTHS depois do mês atual.
 */
export function pendingOccurrences(schedule: RecurrenceSchedule, generatedThrough: number, currentMonth: string): Occurrence[] {
  const last = lastSeq(schedule);
  const horizon = addMonths(currentMonth, HORIZON_MONTHS);
  const result: Occurrence[] = [];
  for (let seq = generatedThrough + 1; last === null || seq <= last; seq += 1) {
    const month = occurrenceMonth(schedule, seq);
    if (schedule.kind !== 'installments' && month > horizon) break;
    result.push({ seq, month, due_date: dueDateIn(month, schedule.due_day) });
    if (result.length >= 240) break;
  }
  return result;
}

export type ExpenseStatus = 'open' | 'overdue' | 'paid';

/** Paga quando a soma das baixas cobre o valor; senão vencida se o vencimento passou. */
export const expenseStatus = (amount: number, paid: number, dueDate: string, today: string): ExpenseStatus => {
  if (Math.round(paid * 100) >= Math.round(amount * 100)) return 'paid';
  return dueDate < today ? 'overdue' : 'open';
};

// ── Orçamento ─────────────────────────────────────────────────────────────────

export interface BudgetRaw {
  category: ExpenseCategory;
  budgeted: number | null;
  realized: number;
  committed: number;
}

export interface BudgetLine extends BudgetRaw {
  /** Orçado − realizado − comprometido; null sem orçado. */
  balance: number | null;
  /** Realizado ÷ orçado, em %; null sem orçado (ou orçado zero). */
  execution_pct: number | null;
  /** Execução acima de 100% (RN-92). */
  over_budget: boolean;
  /** Realizado + comprometido passa do orçado (vai estourar). */
  over_with_committed: boolean;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function buildBudget(rows: BudgetRaw[]): { lines: BudgetLine[]; totals: Omit<BudgetLine, 'category'> } {
  const byCategory = new Map(rows.map((row) => [row.category, row]));
  const line = (raw: Omit<BudgetRaw, 'category'>) => {
    const budgeted = raw.budgeted === null ? null : round2(raw.budgeted);
    const realized = round2(raw.realized);
    const committed = round2(raw.committed);
    const execution = budgeted ? round2((realized / budgeted) * 100) : null;
    return {
      budgeted,
      realized,
      committed,
      balance: budgeted === null ? null : round2(budgeted - realized - committed),
      execution_pct: execution,
      over_budget: budgeted !== null && realized > budgeted,
      over_with_committed: budgeted !== null && realized + committed > budgeted,
    };
  };
  const lines = EXPENSE_CATEGORIES.map((category) => {
    const raw = byCategory.get(category) ?? { category, budgeted: null, realized: 0, committed: 0 };
    return { category, ...line(raw) };
  });
  const anyBudget = lines.some((item) => item.budgeted !== null);
  const totals = line({
    budgeted: anyBudget ? lines.reduce((sum, item) => sum + (item.budgeted ?? 0), 0) : null,
    realized: lines.reduce((sum, item) => sum + item.realized, 0),
    committed: lines.reduce((sum, item) => sum + item.committed, 0),
  });
  return { lines, totals };
}
