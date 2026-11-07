// Sugestões da conciliação (RN-15): para cada linha pendente do extrato, o que ela provavelmente é.
// Nada é lançado aqui: a tela mostra a sugestão, a pessoa marca e confirma. Lógica pura.

export type LineAction = 'existing' | 'sale' | 'transfer' | 'external_transfer' | 'withdrawal' | 'expense' | 'other' | 'ignore';

export interface MatchLine {
  id: number;
  account_id: number;
  posted_at: string;
  amount: number;
  description: string;
  memo: string | null;
  bank_ref: string | null;
}

/** Movimentação do HUB ainda sem linha de extrato. */
export interface MatchTransaction {
  id: number;
  account_id: number;
  transaction_type: 'in' | 'out';
  amount: number;
  occurred_at: string;
  label: string;
}

/** Venda paga sem entrada no caixa. */
export interface MatchSale {
  payment_id: number;
  sale_order_id: number;
  total: number;
  at: string;
  client_name: string | null;
  method: string | null;
}

/** Despesa em aberto. */
export interface MatchExpense {
  id: number;
  description: string;
  counterparty: string | null;
  remaining: number;
  due_date: string;
}

/** Empresa e sócio (issue #35): Pix entre eles e as contas do HUB é transferência, não receita nem despesa. */
export const OWN_NAMES = ['Wallace Junio Borges Bonifacio', 'Biopharma Quimico Nacional', 'PHC Marketing e Solucao'];

export interface MatchContext {
  /** Nomes de quem é a própria empresa ou o sócio: Pix para eles é transferência para outro banco. */
  ownNames: string[];
  /** Por conta: dia em que as vendas no cartão passaram a entrar sozinhas no caixa (repasse depois disso já está contado). */
  cardAutoSince: Record<number, string | null>;
  /** Por conta: último dia de extrato importado. Depois dele, a outra ponta de uma transferência ainda pode chegar. */
  lastDayByAccount?: Record<number, string>;
}

export interface Suggestion {
  action: LineAction;
  /** Vem marcada na tela. */
  selected: boolean;
  reason: string;
  transaction_id?: number;
  payment_id?: number;
  counterpart_line_id?: number;
  expense_id?: number;
  category?: string;
  /** Outras opções para trocar na tela. */
  sales: MatchSale[];
  transactions: MatchTransaction[];
  expenses: MatchExpense[];
}

export const CATEGORY = {
  externalOut: 'Transferência para outro banco',
  externalIn: 'Transferência de outro banco',
  withdrawal: 'Retirada de sócio',
  cardSettlement: 'Repasse de cartão',
  pixRefund: 'Devolução de Pix',
  goods: 'Compra de mercadoria',
  otherIn: 'Recebimento avulso',
  other: 'Outros',
} as const;

const DAY_MS = 86_400_000;
const daysApart = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / DAY_MS;
const sameMoney = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.005;
const SP_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const spDay = (iso: string) => SP_DAY.format(new Date(iso));

/** Minúsculas, sem acento, sem "pix", números e pontuação. */
export const normalizeName = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !['pix', 'ltda', 'enviado', 'recebido', 'pagamento', 'com', 'dos', 'das'].includes(word));

/** Mesmo primeiro nome ou duas palavras em comum. */
export function namesMatch(description: string, name: string | null) {
  if (!name) return false;
  const words = new Set(normalizeName(description));
  const target = normalizeName(name);
  if (!target.length) return false;
  const common = target.filter((word) => words.has(word)).length;
  return words.has(target[0]) || common >= 2;
}

const includesName = (description: string, names: string[]) => {
  const text = normalizeName(description).join(' ');
  return names.some((name) => {
    const target = normalizeName(name).join(' ');
    return target.length > 0 && text.includes(target);
  });
};

const isCardSettlement = (line: MatchLine) => /dep[oó]sito infinitepay/i.test(line.memo ?? '') || /^vendas?\b/i.test(line.description);
const isPixRefund = (line: MatchLine) => /devolvid/i.test(line.memo ?? '');

/**
 * Sugestão de cada linha. Cada movimentação, venda ou contrapartida é sugerida para uma linha só
 * (as linhas mais antigas escolhem primeiro).
 */
export function suggestMatches(
  lines: MatchLine[],
  data: { transactions: MatchTransaction[]; sales: MatchSale[]; expenses: MatchExpense[] },
  context: MatchContext,
): Map<number, Suggestion> {
  const result = new Map<number, Suggestion>();
  const usedTransactions = new Set<number>();
  const usedSales = new Set<number>();
  const usedExpenses = new Set<number>();
  const paired = new Set<number>();
  const ordered = [...lines].sort((a, b) => a.posted_at.localeCompare(b.posted_at) || a.id - b.id);

  const set = (line: MatchLine, suggestion: Omit<Suggestion, 'sales' | 'transactions' | 'expenses'> & Partial<Suggestion>) =>
    result.set(line.id, { sales: [], transactions: [], expenses: [], ...suggestion });

  // 1. Saída e devolução dela no mesmo extrato (mesma referência): as duas se anulam.
  for (const line of ordered) {
    if (paired.has(line.id) || !line.bank_ref) continue;
    const reverse = ordered.find(
      (other) => other.id !== line.id && !paired.has(other.id) && other.account_id === line.account_id && other.bank_ref === line.bank_ref && Math.abs(other.amount + line.amount) < 0.005,
    );
    if (!reverse) continue;
    paired.add(line.id).add(reverse.id);
    for (const item of [line, reverse]) {
      set(item, { action: 'ignore', selected: true, reason: 'Desfeito no próprio extrato (saída e devolução com a mesma referência)' });
    }
  }

  // 2. Transferência entre duas contas do HUB: valor igual e sinal oposto, até 2 dias de diferença, e as duas
  // pontas em nome da empresa ou do sócio (sem isso, um Pix de cliente e um pagamento do mesmo valor se confundiriam).
  for (const line of ordered) {
    if (paired.has(line.id) || line.amount >= 0) continue;
    const candidates = ordered
      .filter(
        (other) =>
          !paired.has(other.id) &&
          other.account_id !== line.account_id &&
          other.amount > 0 &&
          sameMoney(other.amount, line.amount) &&
          daysApart(other.posted_at, line.posted_at) <= 2 &&
          includesName(line.description, context.ownNames) &&
          includesName(other.description, context.ownNames),
      )
      .sort((a, b) => daysApart(a.posted_at, line.posted_at) - daysApart(b.posted_at, line.posted_at));
    const other = candidates[0];
    if (!other) continue;
    paired.add(line.id).add(other.id);
    const selected = candidates.length === 1 || spDay(other.posted_at) === spDay(line.posted_at);
    set(line, { action: 'transfer', selected, reason: 'Mesmo valor entrou em outra conta', counterpart_line_id: other.id });
    set(other, { action: 'transfer', selected, reason: 'Mesmo valor saiu de outra conta', counterpart_line_id: line.id });
  }

  for (const line of ordered) {
    if (result.has(line.id)) continue;
    const type = line.amount > 0 ? 'in' : 'out';

    // 3. Já lançada no HUB (venda pelo link, pagamento de despesa, lançamento manual): só liga.
    const transactions = data.transactions
      .filter((t) => !usedTransactions.has(t.id) && t.account_id === line.account_id && t.transaction_type === type && sameMoney(t.amount, line.amount) && daysApart(t.occurred_at, line.posted_at) <= 3)
      .sort((a, b) => daysApart(a.occurred_at, line.posted_at) - daysApart(b.occurred_at, line.posted_at));
    if (transactions.length) {
      usedTransactions.add(transactions[0].id);
      set(line, {
        action: 'existing',
        selected: transactions.length === 1,
        reason: transactions.length === 1 ? 'Já está no HUB' : `${transactions.length} movimentações do HUB com esse valor`,
        transaction_id: transactions[0].id,
        transactions,
      });
      continue;
    }

    if (type === 'in') {
      // 4. Pix de cliente: venda paga sem entrada no caixa, mesmo valor, até 3 dias.
      const sales = data.sales
        .filter((sale) => !usedSales.has(sale.payment_id) && sameMoney(sale.total, line.amount) && daysApart(sale.at, line.posted_at) <= 3)
        .sort((a, b) => Number(namesMatch(line.description, b.client_name)) - Number(namesMatch(line.description, a.client_name)) || daysApart(a.at, line.posted_at) - daysApart(b.at, line.posted_at));
      if (sales.length) {
        const named = sales.filter((sale) => namesMatch(line.description, sale.client_name));
        usedSales.add(sales[0].payment_id);
        set(line, {
          action: 'sale',
          selected: named.length === 1,
          reason: named.length === 1 ? 'Venda com o mesmo valor e nome do cliente' : sales.length === 1 ? 'Venda com o mesmo valor (confira o cliente)' : `${sales.length} vendas possíveis`,
          payment_id: sales[0].payment_id,
          sales,
        });
        continue;
      }
    } else {
      // 5. Despesa em aberto com o mesmo valor, até 10 dias do vencimento.
      const expenses = data.expenses
        .filter((expense) => !usedExpenses.has(expense.id) && sameMoney(expense.remaining, line.amount) && daysApart(`${expense.due_date}T15:00:00Z`, line.posted_at) <= 10)
        .sort((a, b) => daysApart(`${a.due_date}T15:00:00Z`, line.posted_at) - daysApart(`${b.due_date}T15:00:00Z`, line.posted_at));
      if (expenses.length) {
        usedExpenses.add(expenses[0].id);
        const named = expenses.filter((expense) => namesMatch(line.description, expense.counterparty ?? expense.description));
        set(line, {
          action: 'expense',
          selected: expenses.length === 1 && named.length === 1,
          reason: 'Despesa em aberto com o mesmo valor',
          expense_id: expenses[0].id,
          expenses,
        });
        continue;
      }
    }

    // 6. Regras pela descrição.
    if (includesName(line.description, context.ownNames)) {
      const day = spDay(line.posted_at);
      const waiting = Object.entries(context.lastDayByAccount ?? {}).some(([account, last]) => Number(account) !== line.account_id && day > last);
      if (waiting) {
        set(line, {
          action: 'external_transfer',
          selected: false,
          reason: 'A outra conta ainda não tem extrato deste dia: importe o dela e esta linha vira transferência entre contas sozinha',
          category: type === 'out' ? CATEGORY.externalOut : CATEGORY.externalIn,
        });
        continue;
      }
      set(line, {
        action: 'external_transfer',
        selected: true,
        reason: 'Conta da própria empresa ou do sócio',
        category: type === 'out' ? CATEGORY.externalOut : CATEGORY.externalIn,
      });
      continue;
    }
    if (type === 'in' && isCardSettlement(line)) {
      const since = context.cardAutoSince[line.account_id];
      if (since && spDay(line.posted_at) >= since) {
        set(line, { action: 'ignore', selected: false, reason: 'As vendas no cartão já entram no caixa pelo pedido: o repasse contaria duas vezes' });
      } else {
        set(line, { action: 'other', selected: true, reason: 'Repasse das vendas no cartão', category: CATEGORY.cardSettlement });
      }
      continue;
    }
    if (type === 'out' && /ebanx|binance/i.test(line.description)) {
      set(line, {
        action: 'other',
        selected: false,
        reason: 'Pagamento internacional: se a compra já foi paga na tela de Compras, ligue ao pagamento dela em vez de lançar de novo',
        category: CATEGORY.goods,
      });
      continue;
    }
    if (isPixRefund(line)) {
      set(line, { action: 'other', selected: true, reason: 'Pix devolvido', category: CATEGORY.pixRefund });
      continue;
    }
    if (type === 'in' && /^pix\b/i.test(line.description)) {
      set(line, { action: 'other', selected: false, reason: 'Nenhuma venda encontrada: ligue a uma venda ou lance como entrada', category: CATEGORY.otherIn });
      continue;
    }
    set(line, { action: 'other', selected: true, reason: 'Sem regra: vai como Outros', category: CATEGORY.other });
  }
  return result;
}
