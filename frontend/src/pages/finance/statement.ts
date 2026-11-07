// Extrato: rótulo de cada movimentação e saldo depois de cada linha.
// Lógica pura (sem imports de runtime), testada em tests/statement.test.mjs.

export interface StatementLine {
  type: 'in' | 'out';
  amount: number;
  category: string;
  referenceType: string | null;
  transferId: string | null;
  counterpartAccount: string | null;
}

const SYSTEM_CATEGORIES: Record<string, string> = {
  transfer: 'Transferência',
  partner_payment: 'Pagamento a parceiro',
  expense: 'Pagamento de despesa',
  sale: 'Venda',
  sale_refund: 'Estorno de venda',
  receivable: 'Recebimento de fiado'
};

export const IN_CATEGORIES = ['Aporte de sócio', 'Recebimento avulso', 'Rendimento', 'Ajuste de saldo', 'Outros'];
export const OUT_CATEGORIES = ['Retirada de sócio', 'Pagamento avulso', 'Tarifa bancária', 'Ajuste de saldo', 'Outros'];

/** "Transferência para PicPay", "Pagamento a parceiro", ou a categoria lançada. */
export const lineTitle = (line: StatementLine) => {
  if (line.transferId) {
    const other = line.counterpartAccount ?? 'outra conta';
    return line.type === 'out' ? `Transferência para ${other}` : `Transferência de ${other}`;
  }
  return SYSTEM_CATEGORIES[line.category] ?? line.category;
};

/** Lançamento manual (sem vínculo com outra tela): pode ser removido aqui. */
export const isManual = (line: StatementLine) => !line.referenceType;

/** Saldo depois de cada linha, a partir do saldo do início do período; null sem saldo inicial. */
export const runningBalances = (balanceBefore: number | null, lines: StatementLine[]) => {
  if (balanceBefore === null) return lines.map(() => null);
  let balance = balanceBefore;
  return lines.map((line) => {
    balance = Math.round((balance + (line.type === 'in' ? line.amount : -line.amount)) * 100) / 100;
    return balance;
  });
};

/** Entradas e saídas do período. Com todas as contas, as transferências se anulam e ficam de fora. */
export const periodTotals = (lines: StatementLine[], allAccounts: boolean) => {
  const counted = allAccounts ? lines.filter((line) => !line.transferId) : lines;
  const sum = (type: 'in' | 'out') =>
    Math.round(counted.filter((line) => line.type === type).reduce((total, line) => total + line.amount, 0) * 100) / 100;
  return { in: sum('in'), out: sum('out') };
};
