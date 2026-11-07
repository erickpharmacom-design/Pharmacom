// Mesmo cálculo do backend (backend/src/purchases/purchases.ts) para a prévia na tela:
// frete do freteiro rateado pelo valor dos itens e custo unitário final em reais (RN-54, RN-55).

export type Currency = 'BRL' | 'USD';
export type FreightMode = 'percent' | 'fixed';

export interface PriceInput {
  currency: Currency;
  exchangeRate: number | null;
  freightMode: FreightMode | null;
  freightValue: number | null;
  items: Array<{ quantity: number; unitPrice: number }>;
}

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

export const rateOf = (input: Pick<PriceInput, 'currency' | 'exchangeRate'>) => (input.currency === 'USD' ? input.exchangeRate ?? 0 : 1);

export function pricePurchase(input: PriceInput) {
  const rate = rateOf(input);
  const valid = input.items.filter((item) => item.quantity > 0);
  const goods = valid.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const freight = !input.freightMode || !input.freightValue ? 0 : input.freightMode === 'percent' ? (goods * input.freightValue) / 100 : input.freightValue;
  const items = input.items.map((item) => {
    if (!(item.quantity > 0)) return { freightShareBrl: 0, finalUnitCost: 0 };
    const share = goods > 0 ? (freight * item.quantity * item.unitPrice) / goods : freight / valid.length;
    const shareBrl = share * rate;
    return { freightShareBrl: round(shareBrl, 4), finalUnitCost: round(item.unitPrice * rate + shareBrl / item.quantity, 4) };
  });
  const goodsBrl = round(goods * rate, 2);
  const freightBrl = round(freight * rate, 2);
  return { items, goods: round(goods, 2), freight: round(freight, 2), goodsBrl, freightBrl, totalBrl: round(goodsBrl + freightBrl, 2) };
}

/** Entrega prevista = data da compra + prazo do fornecedor (RN-56). */
export const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const money = (value: number, currency: Currency = 'BRL', digits = 2) =>
  value.toLocaleString('pt-BR', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits });

export const qty = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

export const STATUS_LABEL: Record<'draft' | 'confirmed' | 'received' | 'cancelled', string> = {
  draft: 'Rascunho',
  confirmed: 'Em trânsito',
  received: 'Recebida',
  cancelled: 'Cancelada'
};
