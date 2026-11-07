// Totais do resultado dos parceiros para o filtro da tela (soma das linhas + retorno e CAC do conjunto).
// Lógica pura (sem imports de runtime), testada em tests/partnerResults.test.mjs.

export interface PartnerResultLine {
  revenue: number;
  cmv: number;
  cost: number;
  result: number;
  newClients: number;
}

export interface PartnerResultSummary extends PartnerResultLine {
  /** Resultado ÷ custo (%); null sem custo: retorno sem base, não infinito. */
  returnPct: number | null;
  /** Custo ÷ clientes novos; null sem custo ou sem cliente novo. */
  cac: number | null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export const summarizePartnerResults = (lines: PartnerResultLine[]): PartnerResultSummary => {
  const sum = (key: keyof PartnerResultLine) => round2(lines.reduce((total, line) => total + line[key], 0));
  const cost = sum('cost');
  const result = sum('result');
  const newClients = lines.reduce((total, line) => total + line.newClients, 0);
  return {
    revenue: sum('revenue'),
    cmv: sum('cmv'),
    cost,
    result,
    newClients,
    returnPct: cost > 0 ? round2((result / cost) * 100) : null,
    cac: cost > 0 && newClients > 0 ? round2(cost / newClients) : null
  };
};

/** Só quem teve venda ou custo no período aparece na tabela. */
export const hasActivity = (line: PartnerResultLine) => line.revenue > 0 || line.cost > 0;
