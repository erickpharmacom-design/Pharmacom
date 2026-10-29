// Situação do estoque de um produto que vende. Lógica pura, testada em tests/stockStatus.test.mjs.

export type StockStatus = 'out' | 'critical' | 'attention' | 'ok';

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  out: 'Esgotado',
  critical: 'Repor já',
  attention: 'Atenção',
  ok: 'Estoque ok'
};

/** Cobertura em dias (no ritmo de 30 dias) abaixo da qual pede atenção / reposição imediata. */
export const ATTENTION_DAYS = 21;
export const CRITICAL_DAYS = 7;

export const stockStatus = (item: { stock: number; minimumStock: number; coverageDays: number | null }): StockStatus => {
  if (item.stock <= 0) return 'out';
  if (item.coverageDays !== null && item.coverageDays < CRITICAL_DAYS) return 'critical';
  if (item.minimumStock > 0 && item.stock < item.minimumStock) return 'critical';
  if (item.coverageDays !== null && item.coverageDays < ATTENTION_DAYS) return 'attention';
  if (item.minimumStock > 0 && item.stock < item.minimumStock * 1.5) return 'attention';
  return 'ok';
};
