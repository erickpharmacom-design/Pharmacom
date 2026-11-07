// Reposição (RN-106 a RN-108): em trânsito, ponto de reposição, compra sugerida e valor do estoque.

/** Cobertura alvo quando o produto não tem parâmetro. */
export const DEFAULT_COVERAGE_DAYS = 30;

export interface StockParams {
  safety_stock: number | null;
  coverage_days: number | null;
  min_order: number | null;
  order_multiple: number | null;
}

export interface ReplenishmentRaw extends StockParams {
  product_id: number;
  name: string;
  code: string;
  brand_name: string | null;
  supplier_name: string | null;
  lead_time_days: number | null;
  available: number;
  in_transit: number;
  /** Vendido nos últimos 30 dias (vendas pagas). */
  sold_30d: number;
  /** Soma das camadas: quantidade restante × custo (RN-108). */
  stock_value: number;
  /** Custo da camada mais antiga com saldo, o próximo a vender (RN-66). */
  next_cost: number | null;
}

export interface ReplenishmentRow extends ReplenishmentRaw {
  daily_usage: number;
  reorder_point: number;
  /** Quantidade sugerida (0 = não comprar agora). */
  suggested: number;
  /** Disponível + em trânsito até o ponto de reposição. */
  below_reorder: boolean;
  /** Sem prazo de entrega no fornecedor: conta como 0 dia. */
  missing_lead_time: boolean;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

/**
 * consumo diário = vendido em 30 dias ÷ 30; ponto de reposição = consumo × prazo + estoque de segurança;
 * se disponível + em trânsito ≤ ponto, sugere o necessário para cobrir prazo + cobertura alvo,
 * arredondado ao múltiplo e respeitando o pedido mínimo.
 */
export function replenishmentFor(raw: ReplenishmentRaw): ReplenishmentRow {
  const daily = raw.sold_30d / 30;
  const lead = raw.lead_time_days ?? 0;
  const safety = raw.safety_stock ?? 0;
  const coverage = raw.coverage_days ?? DEFAULT_COVERAGE_DAYS;
  const reorder = daily * lead + safety;
  const position = raw.available + raw.in_transit;
  const below = (daily > 0 || safety > 0) && position <= reorder + 1e-9;
  let suggested = 0;
  if (below) {
    const need = daily * (lead + coverage) + safety - position;
    if (need > 0) {
      const multiple = raw.order_multiple ?? 1;
      suggested = Math.ceil(need / multiple - 1e-9) * multiple;
      if (raw.min_order && suggested < raw.min_order) suggested = Math.ceil(raw.min_order / multiple - 1e-9) * multiple;
    }
  }
  return {
    ...raw,
    daily_usage: round3(daily),
    reorder_point: round3(reorder),
    suggested: round3(suggested),
    below_reorder: below,
    missing_lead_time: raw.lead_time_days === null,
  };
}
