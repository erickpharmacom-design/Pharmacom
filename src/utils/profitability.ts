/**
 * Margem (%) no sistema significa margem sobre a venda:
 *   (preço de venda - custo) / preço de venda
 *
 * O resultado público é limitado ao intervalo de 0% a 100%.
 * Acréscimo sobre o custo (markup) é outra métrica e não deve ser exibido
 * nem persistido como margem.
 */
export const clampPercentage = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
};

export const calculateSalesMarginPercent = (cost: number, sale: number) => {
  if (!Number.isFinite(cost) || !Number.isFinite(sale) || sale <= 0) return 0;
  return clampPercentage(((sale - cost) / sale) * 100);
};

export const calculateSalesMarginRatio = (cost: number, sale: number) =>
  calculateSalesMarginPercent(cost, sale) / 100;
