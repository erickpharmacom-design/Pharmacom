// Forma de pagamento da venda manual e fiado: taxa, validação e situação. Lógica pura
// (sem imports de runtime), testada em tests/salePayment.test.mjs.

export type SaleMethod = 'pix' | 'credit_card' | 'fiado';

export interface FeeRow {
  accountId: number;
  method: 'pix' | 'credit_card';
  installments: number;
  feePct: number;
}

export interface SaleAccountOption {
  id: number;
  name: string;
  isCentral: boolean;
  openingDate: string;
}

export interface SalePaymentDraft {
  method: SaleMethod;
  accountId: number | null;
  installments: number;
  dueDate: string;
}

export const METHOD_OPTIONS: { value: SaleMethod; label: string }[] = [
  { value: 'pix', label: 'Pix' },
  { value: 'credit_card', label: 'Cartão' },
  { value: 'fiado', label: 'Fiado' }
];

const round2 = (value: number) => Math.round(value * 100) / 100;

/** % da tabela (conta × forma × parcelas); sem linha = sem taxa. */
export const feePctFor = (fees: FeeRow[], draft: Pick<SalePaymentDraft, 'method' | 'accountId' | 'installments'>) => {
  if (draft.method === 'fiado' || !draft.accountId) return 0;
  const installments = draft.method === 'credit_card' ? draft.installments : 1;
  return fees.find((fee) => fee.accountId === draft.accountId && fee.method === draft.method && fee.installments === installments)?.feePct ?? 0;
};

/** Taxa paga pelo cliente e total a cobrar (o faturamento fica com o valor do pedido). */
export const chargeFor = (orderTotal: number, pct: number) => {
  const fee = round2((orderTotal * pct) / 100);
  return { fee, total: round2(orderTotal + fee) };
};

/** Conta sugerida: cartão na InfinitePay; Pix no caixa central. */
export const defaultAccountFor = (method: SaleMethod, accounts: SaleAccountOption[]) => {
  if (method === 'fiado') return null;
  if (method === 'credit_card') {
    const infinite = accounts.find((account) => account.name.toLowerCase().includes('infinite'));
    if (infinite) return infinite.id;
  }
  return accounts.find((account) => account.isCentral)?.id ?? accounts[0]?.id ?? null;
};

/** Problema antes de registrar; null se ok. */
export const draftProblem = (draft: SalePaymentDraft, ctx: { today: string; includeDelivery: boolean }) => {
  if (draft.method === 'fiado') {
    if (ctx.includeDelivery) return 'Fiado só em venda sem entrega.';
    if (!draft.dueDate) return 'Informe o vencimento do fiado.';
    if (draft.dueDate < ctx.today) return 'O vencimento do fiado não pode ser antes de hoje.';
    return null;
  }
  if (!draft.accountId) return 'Escolha a conta que recebeu o pagamento.';
  return null;
};

export const toTermsBody = (draft: SalePaymentDraft) => ({
  method: draft.method,
  account_id: draft.method === 'fiado' ? null : draft.accountId,
  installments: draft.method === 'credit_card' ? draft.installments : 1,
  due_date: draft.method === 'fiado' ? draft.dueDate : null
});

// ── Contas a receber ──────────────────────────────────────────────────────────

export type ReceivableStatus = 'open' | 'due_today' | 'overdue' | 'settled';

export const RECEIVABLE_STATUS_LABELS: Record<ReceivableStatus, string> = {
  open: 'A vencer',
  due_today: 'Vence hoje',
  overdue: 'Vencido',
  settled: 'Recebido'
};

export interface ReceivableLike {
  status: ReceivableStatus;
  openAmount: number;
}

/** Cards: total em aberto, vence hoje e vencido. */
export const receivablesSummary = (items: ReceivableLike[]) => {
  const sum = (list: ReceivableLike[]) => round2(list.reduce((total, item) => total + item.openAmount, 0));
  const open = items.filter((item) => item.status !== 'settled');
  const today = open.filter((item) => item.status === 'due_today');
  const overdue = open.filter((item) => item.status === 'overdue');
  return {
    open: { count: open.length, total: sum(open) },
    dueToday: { count: today.length, total: sum(today) },
    overdue: { count: overdue.length, total: sum(overdue) }
  };
};

/** "Vencido há 3 dias" / "Vence hoje" / "Vence em 12/11". */
export const dueText = (status: ReceivableStatus, dueDate: string, daysLate: number) => {
  if (status === 'due_today') return 'Vence hoje';
  if (status === 'overdue') return `Vencido há ${daysLate} dia${daysLate !== 1 ? 's' : ''}`;
  if (status === 'settled') return 'Recebido';
  return `Vence em ${dueDate.slice(8, 10)}/${dueDate.slice(5, 7)}`;
};
