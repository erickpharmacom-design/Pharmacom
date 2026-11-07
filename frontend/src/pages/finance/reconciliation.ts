// Conciliação: a escolha de cada linha do extrato antes de lançar.
// Lógica pura (sem imports de runtime), testada em tests/reconciliation.test.mjs.

export type LineAction = 'existing' | 'sale' | 'transfer' | 'external_transfer' | 'withdrawal' | 'expense' | 'other' | 'ignore';

export interface Decision {
  selected: boolean;
  action: LineAction;
  transactionId: number | null;
  paymentId: number | null;
  counterpartLineId: number | null;
  expenseId: number | null;
  category: string | null;
}

interface SuggestionLike {
  action: LineAction;
  selected: boolean;
  transactionId: number | null;
  paymentId: number | null;
  counterpartLineId: number | null;
  expenseId: number | null;
  category: string | null;
}

export const ACTION_LABELS: Record<LineAction, string> = {
  sale: 'Ligar a uma venda',
  existing: 'Já está no HUB',
  transfer: 'Transferência entre contas',
  external_transfer: 'Transferência de/para outro banco',
  withdrawal: 'Retirada de sócio',
  expense: 'Pagar despesa em aberto',
  other: 'Outra entrada/saída',
  ignore: 'Ignorar'
};

/** Ações que fazem sentido para uma entrada ou uma saída. */
export const actionsFor = (amount: number): LineAction[] =>
  amount > 0
    ? ['sale', 'existing', 'transfer', 'external_transfer', 'other', 'ignore']
    : ['existing', 'transfer', 'external_transfer', 'withdrawal', 'expense', 'other', 'ignore'];

export const IN_CATEGORIES = ['Recebimento avulso', 'Repasse de cartão', 'Aporte de sócio', 'Rendimento', 'Estorno recebido', 'Outros'];
export const OUT_CATEGORIES = ['Outros', 'Compra de mercadoria', 'Pagamento avulso', 'Tarifa bancária', 'Devolução de Pix', 'Marketing'];

/** Categoria de partida quando a pessoa troca a ação. */
export const defaultCategory = (action: LineAction, amount: number): string | null => {
  if (action === 'external_transfer') return amount > 0 ? 'Transferência de outro banco' : 'Transferência para outro banco';
  if (action === 'withdrawal') return 'Retirada de sócio';
  if (action === 'other') return amount > 0 ? 'Recebimento avulso' : 'Outros';
  return null;
};

export const fromSuggestion = (suggestion: SuggestionLike | null, amount: number): Decision =>
  suggestion
    ? {
        selected: suggestion.selected,
        action: suggestion.action,
        transactionId: suggestion.transactionId,
        paymentId: suggestion.paymentId,
        counterpartLineId: suggestion.counterpartLineId,
        expenseId: suggestion.expenseId,
        category: suggestion.category ?? defaultCategory(suggestion.action, amount)
      }
    : { selected: false, action: 'other', transactionId: null, paymentId: null, counterpartLineId: null, expenseId: null, category: defaultCategory('other', amount) };

/** Troca de ação: mantém o que já foi escolhido para as outras e põe a categoria de partida. */
export const withAction = (decision: Decision, action: LineAction, amount: number): Decision => ({
  ...decision,
  action,
  category: ['external_transfer', 'withdrawal', 'other'].includes(action) ? defaultCategory(action, amount) : decision.category
});

/** O que falta escolher para lançar; null se pronto. */
export const decisionProblem = (decision: Decision): string | null => {
  switch (decision.action) {
    case 'sale':
      return decision.paymentId ? null : 'Escolha a venda';
    case 'existing':
      return decision.transactionId ? null : 'Escolha a movimentação do HUB';
    case 'transfer':
      return decision.counterpartLineId ? null : 'Escolha a linha da outra conta';
    case 'expense':
      return decision.expenseId ? null : 'Escolha a despesa';
    case 'ignore':
      return null;
    default:
      return decision.category?.trim() ? null : 'Escolha a categoria';
  }
};

/** Corpo da linha para lançar (só o campo que a ação usa). */
export const toApplyItem = (lineId: number, decision: Decision) => {
  const base = { lineId, action: decision.action };
  switch (decision.action) {
    case 'sale':
      return { ...base, paymentId: decision.paymentId };
    case 'existing':
      return { ...base, transactionId: decision.transactionId };
    case 'transfer':
      return { ...base, counterpartLineId: decision.counterpartLineId };
    case 'expense':
      return { ...base, expenseId: decision.expenseId };
    case 'ignore':
      return base;
    default:
      return { ...base, category: decision.category?.trim() ?? null };
  }
};

/** "07/11 12:27" (ou só a data, quando o banco não manda a hora). */
export const lineWhen = (postedAt: string, hasTime: boolean) => {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {})
  }).format(new Date(postedAt));
  return parts.replace(',', '');
};
