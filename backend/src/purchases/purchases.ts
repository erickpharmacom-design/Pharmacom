// Regras puras de compra (RN-50 a RN-57): moeda, cotação, frete do freteiro rateado pelo valor
// dos itens e custo unitário final em reais.

export const CURRENCIES = ['BRL', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];
export type FreightMode = 'percent' | 'fixed';

export interface PurchaseItemInput {
  product_id: number;
  quantity: number;
  /** Preço unitário na moeda da compra. */
  unit_price: number;
}

export interface PurchaseInput {
  supplier_id: number;
  order_date: string;
  currency: Currency;
  /** Reais por dólar; null em compra em real. */
  exchange_rate: number | null;
  exchange_rate_source: 'ptax' | 'manual' | null;
  freight_supplier_id: number | null;
  freight_mode: FreightMode | null;
  /** % sobre o total da compra ou valor fechado na moeda da compra. */
  freight_value: number | null;
  expected_delivery: string | null;
  notes: string | null;
  items: PurchaseItemInput[];
}

export interface PricedItem extends PurchaseItemInput {
  /** Parte do frete do item, em reais. */
  freight_share: number;
  /** (preço × cotação) + (frete do item ÷ quantidade), em reais, 4 casas (RN-55). */
  final_unit_cost: number;
}

export interface PurchaseTotals {
  /** Mercadoria na moeda da compra. */
  goods: number;
  /** Frete na moeda da compra. */
  freight: number;
  goods_brl: number;
  freight_brl: number;
  total_brl: number;
}

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};
export const cents = (value: number) => round(value, 2);

/** Cotação efetiva: 1 em compra em real (RN-51). */
export const rateOf = (input: Pick<PurchaseInput, 'currency' | 'exchange_rate'>) =>
  input.currency === 'USD' ? input.exchange_rate ?? 0 : 1;

/** Frete na moeda da compra: % sobre o total ou valor fechado (RN-53). */
export const freightOf = (goods: number, mode: FreightMode | null, value: number | null) => {
  if (!mode || !value) return 0;
  return mode === 'percent' ? (goods * value) / 100 : value;
};

/**
 * Rateia o frete pelo valor de cada item (RN-54) e calcula o custo unitário final em reais (RN-55).
 * Ex.: US$ 10.000 com freteiro a 30% → US$ 3.000 de frete; item de 20% da compra absorve US$ 600.
 */
export function pricePurchase(input: Pick<PurchaseInput, 'currency' | 'exchange_rate' | 'freight_mode' | 'freight_value' | 'items'>): {
  items: PricedItem[];
  totals: PurchaseTotals;
} {
  const rate = rateOf(input);
  const goods = input.items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const freight = freightOf(goods, input.freight_mode, input.freight_value);
  const items = input.items.map((item) => {
    const value = item.quantity * item.unit_price;
    const share = goods > 0 ? (freight * value) / goods : freight / input.items.length;
    const shareBrl = share * rate;
    return {
      ...item,
      freight_share: round(shareBrl, 4),
      final_unit_cost: round(item.unit_price * rate + shareBrl / item.quantity, 4),
    };
  });
  const goodsBrl = cents(goods * rate);
  const freightBrl = cents(freight * rate);
  return {
    items,
    totals: { goods: cents(goods), freight: cents(freight), goods_brl: goodsBrl, freight_brl: freightBrl, total_brl: cents(goodsBrl + freightBrl) },
  };
}

/** Problema que impede salvar a compra, ou null. */
export function purchaseProblem(input: PurchaseInput): string | null {
  if (input.items.length === 0) return 'Inclua pelo menos um produto.';
  if (input.items.some((item) => !(item.quantity > 0))) return 'Quantidade precisa ser maior que zero.';
  if (input.items.some((item) => !(item.unit_price >= 0))) return 'Preço não pode ser negativo.';
  if (new Set(input.items.map((item) => item.product_id)).size !== input.items.length) return 'O mesmo produto aparece duas vezes. Junte numa linha só.';
  if (input.currency === 'USD' && !(input.exchange_rate && input.exchange_rate > 0)) return 'Informe a cotação do dólar.';
  if (input.freight_mode && input.freight_value && !input.freight_supplier_id) return 'Escolha o freteiro do frete.';
  if (input.freight_supplier_id && !(input.freight_mode && input.freight_value && input.freight_value > 0)) return 'Informe o % ou o valor do frete.';
  if (input.freight_mode === 'percent' && (input.freight_value ?? 0) > 100) return 'O % do frete vai até 100.';
  if (input.expected_delivery && input.expected_delivery < input.order_date) return 'A entrega prevista não pode ser antes da data da compra.';
  return null;
}

/** Entrega prevista = data da compra + prazo do fornecedor (RN-56). */
export const expectedDelivery = (orderDate: string, leadTimeDays: number | null) => {
  if (leadTimeDays === null || leadTimeDays === undefined) return null;
  const date = new Date(`${orderDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + leadTimeDays);
  return date.toISOString().slice(0, 10);
};
