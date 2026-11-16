// Despesas: rótulos, filtros de contas a pagar e meses. Lógica pura (sem imports de runtime),
// testada em tests/expenses.test.mjs.

export type ExpenseCategory =
  | 'marketing'
  | 'commercial'
  | 'operational'
  | 'administrative'
  | 'taxes'
  | 'financial'
  | 'inventory'
  | 'owner_withdrawal';

export type ExpenseStatus = 'open' | 'overdue' | 'paid';
export type RecurrenceKind = 'monthly' | 'variable' | 'periodic' | 'installments';

/** Categorias da planilha (RN-40), na ordem da DRE. */
export const CATEGORIES: { value: ExpenseCategory; label: string; hint: string }[] = [
  { value: 'marketing', label: 'Marketing', hint: 'Anúncios, agência, brindes, permutas' },
  { value: 'commercial', label: 'Comercial', hint: 'Comissões, ferramentas de venda' },
  { value: 'operational', label: 'Operacional', hint: 'Embalagens, fretes pagos, armazenagem' },
  { value: 'administrative', label: 'Administrativo', hint: 'Aluguel, salários, pró-labore, contador, sistemas' },
  { value: 'taxes', label: 'Impostos', hint: 'DAS (valor real do mês) e outras guias' },
  { value: 'financial', label: 'Financeiro', hint: 'Tarifas bancárias, juros pagos' },
  { value: 'inventory', label: 'Compra de estoque', hint: 'Fornecedores e freteiro · vira CMV na venda' },
  { value: 'owner_withdrawal', label: 'Retirada de sócios', hint: 'Distribuição de lucro · fora do resultado' }
];

export const categoryLabel = (value: string) => CATEGORIES.find((item) => item.value === value)?.label ?? value;

/** Categoria cadastrada em Parâmetros: pertence a um dos grupos acima (é o grupo que manda na DRE). */
export interface CustomCategory {
  id: number;
  name: string;
  group: ExpenseCategory;
  isActive: boolean;
  usageCount: number;
}

/** Valor do <select> de categoria: "g:operational" (grupo) ou "c:7" (categoria cadastrada). */
export const choiceValue = (category: ExpenseCategory, subcategoryId: number | null) => (subcategoryId ? `c:${subcategoryId}` : `g:${category}`);

export const parseChoice = (value: string, customs: CustomCategory[]): { category: ExpenseCategory; subcategoryId: number | null } => {
  if (value.startsWith('c:')) {
    const found = customs.find((item) => item.id === Number(value.slice(2)));
    if (found) return { category: found.group, subcategoryId: found.id };
  }
  return { category: (value.startsWith('g:') ? value.slice(2) : 'administrative') as ExpenseCategory, subcategoryId: null };
};

/** Cada grupo com as categorias cadastradas dentro dele; desativada só aparece se for a escolhida. */
export const categoryOptions = (customs: CustomCategory[], selectedId: number | null = null) =>
  CATEGORIES.map((group) => ({
    group,
    customs: customs.filter((item) => item.group === group.value && (item.isActive || item.id === selectedId))
  }));

/** Nome que aparece na lista: a categoria cadastrada, ou o grupo quando não tem. */
export const expenseCategoryName = (item: { category: string; subcategoryId: number | null }, customs: CustomCategory[]) =>
  (item.subcategoryId ? customs.find((entry) => entry.id === item.subcategoryId)?.name : null) ?? categoryLabel(item.category);

/** Filtro da lista: "g:" pega o grupo inteiro (com as categorias dele); "c:" só aquela categoria. */
export const matchesCategoryFilter = (item: { category: string; subcategoryId: number | null }, filter: string) => {
  if (!filter) return true;
  if (filter.startsWith('c:')) return item.subcategoryId === Number(filter.slice(2));
  return item.category === filter.slice(2);
};

export const KIND_OPTIONS: { value: RecurrenceKind; label: string; hint: string }[] = [
  { value: 'monthly', label: 'Fixa mensal', hint: 'Mesmo valor todo mês (ex.: aluguel)' },
  { value: 'variable', label: 'Valor variável', hint: 'Valor estimado, ajustado quando a conta chega (ex.: energia)' },
  { value: 'periodic', label: 'Periódica', hint: 'Anual ou a cada X meses (ex.: licença, seguro)' },
  { value: 'installments', label: 'Parcelada', hint: 'Número de parcelas com fim (ex.: equipamento em 12x)' }
];

export const kindLabel = (value: string) => KIND_OPTIONS.find((item) => item.value === value)?.label ?? value;

export const STATUS_LABELS: Record<ExpenseStatus, string> = { open: 'A vencer', overdue: 'Vencida', paid: 'Paga' };

export interface ExpenseLike {
  source: 'expense' | 'partner';
  amount: number;
  paidAmount: number;
  dueDate: string;
  lastPaidOn: string | null;
  status: ExpenseStatus;
  category: string;
}

export type PayablesTab = 'open' | 'overdue' | 'paid' | 'all';

/**
 * Aba de contas a pagar. A vencer: vencimento no período. Vencidas: todas em aberto, de qualquer data.
 * Pagas: último pagamento no período. Todas: vencimento no período, mais as vencidas.
 */
export const inTab = (item: ExpenseLike, tab: PayablesTab, start: string, end: string) => {
  const dueInPeriod = item.dueDate >= start && item.dueDate <= end;
  if (tab === 'open') return item.status === 'open' && dueInPeriod;
  if (tab === 'overdue') return item.status === 'overdue';
  if (tab === 'paid') return item.status === 'paid' && item.lastPaidOn !== null && item.lastPaidOn >= start && item.lastPaidOn <= end;
  return dueInPeriod || item.status === 'overdue';
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Quanto falta pagar. */
export const remaining = (item: Pick<ExpenseLike, 'amount' | 'paidAmount'>) => round2(Math.max(item.amount - item.paidAmount, 0));

/** Totais dos cards: em aberto no período, vencido e pago no período. */
export const payablesSummary = (items: ExpenseLike[], start: string, end: string) => {
  const sum = (list: ExpenseLike[], pick: (item: ExpenseLike) => number) => round2(list.reduce((total, item) => total + pick(item), 0));
  const open = items.filter((item) => inTab(item, 'open', start, end));
  const overdue = items.filter((item) => inTab(item, 'overdue', start, end));
  const paid = items.filter((item) => inTab(item, 'paid', start, end));
  return {
    open: { count: open.length, total: sum(open, remaining) },
    overdue: { count: overdue.length, total: sum(overdue, remaining) },
    paid: { count: paid.length, total: sum(paid, (item) => item.amount) }
  };
};

// ── Meses ("2026-11") ─────────────────────────────────────────────────────────

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const addMonths = (month: string, count: number) => {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};

/** "nov/2026" */
export const monthShort = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]}/${month.slice(0, 4)}`;
/** "novembro de 2026" */
export const monthLong = (month: string) => `${MONTHS_LONG[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;

export const lastDayOf = (month: string) => {
  const [year, mon] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(year, mon, 0)).getUTCDate()).padStart(2, '0')}`;
};

/** Vencimento no mês com o dia informado (31 em fevereiro cai no último dia). */
export const dueDateIn = (month: string, day: number) => {
  const last = Number(lastDayOf(month).slice(8));
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

/** Último vencimento de uma parcelada ou de uma recorrência com fim (só mostra na tela). */
export const lastInstallmentDate = (startMonth: string, installments: number, dueDay: number) =>
  dueDateIn(addMonths(startMonth, installments - 1), dueDay);

/** "3/12" na parcelada; "" nas demais. */
export const installmentTag = (seq: number | null, total: number | null) => (seq && total ? `${seq}/${total}` : '');
