// Rentabilidade por produto, marca, pedido e forma de pagamento (RN-100, RN-101). Lógica pura.
// A receita de cada pedido (com frete e taxa, como na DRE) é repartida entre os itens pelo valor
// deles; assim a soma por produto bate com a receita bruta da DRE no período.

export interface ProfitOrder {
  sale_order_id: number;
  /** "2026-10" (mês do pagamento, como na DRE). */
  month: string;
  sold_on: string;
  client_name: string | null;
  payment_type: string | null;
  gross: number;
  discount: number;
  refunded: boolean;
  label_cost: number;
}

export interface ProfitItem {
  sale_order_id: number;
  product_id: number;
  product_name: string;
  brand_name: string | null;
  quantity: number;
  value: number;
  cmv: number;
}

export interface ProfitLine {
  key: string;
  label: string;
  quantity: number;
  orders: number;
  revenue: number;
  refunds: number;
  discounts: number;
  taxes: number;
  cmv: number;
  /** Receita − devoluções − descontos − impostos − CMV. */
  contribution: number;
  /** Contribuição ÷ (receita − devoluções − descontos); null sem base. */
  margin_pct: number | null;
}

/** Produto dentro de um pedido ou de uma marca. */
export interface ProfitProduct {
  label: string;
  quantity: number;
}

/** Item de um pedido, com marca, valor e custo. */
export interface ProfitOrderItem extends ProfitProduct {
  brand: string | null;
  value: number;
  cmv: number;
}

export interface ProductProfitLine extends ProfitLine {
  brand: string | null;
  /** CMV ÷ quantidade vendida (sem estornos); null sem venda. */
  unit_cost: number | null;
}

export interface OrderProfitLine extends ProfitLine {
  sold_on: string;
  products: ProfitOrderItem[];
  payment_label: string;
  label_cost: number;
  /** Contribuição − etiqueta. */
  result: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export const PAYMENT_LABELS: Record<string, string> = {
  pix: 'Pix',
  credit_card: 'Cartão',
  fiado: 'Fiado',
  checkout: 'Link de pagamento',
  cash: 'Dinheiro (antigas)',
};
export const paymentLabel = (type: string | null) => (type && PAYMENT_LABELS[type]) || 'Outros';

interface Accumulator {
  key: string;
  label: string;
  quantity: number;
  orders: Set<number>;
  revenue: number;
  refunds: number;
  discounts: number;
  taxes: number;
  cmv: number;
}

const finish = (acc: Accumulator): ProfitLine => {
  const contribution = acc.revenue - acc.refunds - acc.discounts - acc.taxes - acc.cmv;
  const base = acc.revenue - acc.refunds - acc.discounts;
  return {
    key: acc.key,
    label: acc.label,
    quantity: round2(acc.quantity),
    orders: acc.orders.size,
    revenue: round2(acc.revenue),
    refunds: round2(acc.refunds),
    discounts: round2(acc.discounts),
    taxes: round2(acc.taxes),
    cmv: round2(acc.cmv),
    contribution: round2(contribution),
    margin_pct: base > 0 ? round2((contribution / base) * 100) : null,
  };
};

/**
 * @param taxRates fração de imposto efetiva de cada mês (impostos ÷ base da DRE), já com o DAS lançado.
 */
export function buildProfitability(orders: ProfitOrder[], items: ProfitItem[], taxRates: Record<string, number>) {
  const itemsByOrder = new Map<number, ProfitItem[]>();
  for (const item of items) itemsByOrder.set(item.sale_order_id, [...(itemsByOrder.get(item.sale_order_id) ?? []), item]);

  const groups = { product: new Map<string, Accumulator>(), brand: new Map<string, Accumulator>(), payment: new Map<string, Accumulator>() };
  const add = (map: Map<string, Accumulator>, key: string, label: string, orderId: number, part: Omit<Accumulator, 'key' | 'label' | 'orders'>) => {
    const acc = map.get(key) ?? { key, label, quantity: 0, orders: new Set<number>(), revenue: 0, refunds: 0, discounts: 0, taxes: 0, cmv: 0 };
    acc.quantity += part.quantity;
    acc.orders.add(orderId);
    acc.revenue += part.revenue;
    acc.refunds += part.refunds;
    acc.discounts += part.discounts;
    acc.taxes += part.taxes;
    acc.cmv += part.cmv;
    map.set(key, acc);
  };

  const brandProducts = new Map<string, Map<number, ProfitProduct>>();
  const productInfo = new Map<string, { brand: string | null; costQty: number }>();
  const orderLines: OrderProfitLine[] = [];
  for (const order of orders) {
    const rate = taxRates[order.month] ?? 0;
    const lines = itemsByOrder.get(order.sale_order_id) ?? [];
    const totalValue = lines.reduce((sum, item) => sum + item.value, 0);
    const totalQty = lines.reduce((sum, item) => sum + item.quantity, 0);
    const parts =
      lines.length === 0
        ? [{ item: null, weight: 1 }]
        : lines.map((item) => ({ item, weight: totalValue > 0 ? item.value / totalValue : totalQty > 0 ? item.quantity / totalQty : 1 / lines.length }));
    const payment = paymentLabel(order.payment_type);
    const orderAcc: Accumulator = { key: String(order.sale_order_id), label: order.client_name ?? 'Cliente', quantity: 0, orders: new Set([order.sale_order_id]), revenue: 0, refunds: 0, discounts: 0, taxes: 0, cmv: 0 };
    for (const { item, weight } of parts) {
      const revenue = order.gross * weight;
      const refunds = order.refunded ? (order.gross - order.discount) * weight : 0;
      const discounts = order.refunded ? 0 : order.discount * weight;
      const taxes = Math.max(revenue - refunds - discounts, 0) * rate;
      const cmv = order.refunded || !item ? 0 : item.cmv;
      const part = { quantity: item?.quantity ?? 0, revenue, refunds, discounts, taxes, cmv };
      const productKey = item ? String(item.product_id) : 'none';
      add(groups.product, productKey, item?.product_name ?? 'Pedido sem itens', order.sale_order_id, part);
      add(groups.brand, item?.brand_name ?? 'Sem marca', item?.brand_name ?? 'Sem marca', order.sale_order_id, part);
      if (item) {
        const info = productInfo.get(productKey) ?? { brand: item.brand_name, costQty: 0 };
        if (!order.refunded) info.costQty += item.quantity;
        productInfo.set(productKey, info);
        const brand = brandProducts.get(item.brand_name ?? 'Sem marca') ?? new Map<number, ProfitProduct>();
        const product = brand.get(item.product_id) ?? { label: item.product_name, quantity: 0 };
        product.quantity += item.quantity;
        brand.set(item.product_id, product);
        brandProducts.set(item.brand_name ?? 'Sem marca', brand);
      }
      add(groups.payment, payment, payment, order.sale_order_id, part);
      orderAcc.quantity += part.quantity;
      orderAcc.revenue += revenue;
      orderAcc.refunds += refunds;
      orderAcc.discounts += discounts;
      orderAcc.taxes += taxes;
      orderAcc.cmv += cmv;
    }
    const line = finish(orderAcc);
    const products = lines.map((item) => ({
      label: item.product_name,
      brand: item.brand_name,
      quantity: round2(item.quantity),
      value: round2(item.value),
      cmv: round2(item.cmv),
    }));
    orderLines.push({ ...line, sold_on: order.sold_on, products, payment_label: payment, label_cost: round2(order.label_cost), result: round2(line.contribution - order.label_cost) });
  }

  const sorted = (map: Map<string, Accumulator>) => [...map.values()].map(finish).sort((a, b) => b.revenue - a.revenue);
  const payments = sorted(groups.payment).map((line) => {
    const labels = orderLines.filter((order) => order.payment_label === line.key).reduce((sum, order) => sum + order.label_cost, 0);
    return { ...line, label_cost: round2(labels), result: round2(line.contribution - labels) };
  });
  const all: Accumulator = { key: 'total', label: 'Total', quantity: 0, orders: new Set(orders.map((order) => order.sale_order_id)), revenue: 0, refunds: 0, discounts: 0, taxes: 0, cmv: 0 };
  for (const line of orderLines) {
    all.quantity += line.quantity;
    all.revenue += line.revenue;
    all.refunds += line.refunds;
    all.discounts += line.discounts;
    all.taxes += line.taxes;
    all.cmv += line.cmv;
  }
  return {
    totals: { ...finish(all), label_cost: round2(orderLines.reduce((sum, line) => sum + line.label_cost, 0)) },
    products: sorted(groups.product).map((line): ProductProfitLine => {
      const info = productInfo.get(line.key);
      return { ...line, brand: info?.brand ?? null, unit_cost: info && info.costQty > 0 ? round2(line.cmv / info.costQty) : null };
    }),
    brands: sorted(groups.brand).map((line) => ({
      ...line,
      products: [...(brandProducts.get(line.key)?.values() ?? [])]
        .map((product) => ({ ...product, quantity: round2(product.quantity) }))
        .sort((a, b) => b.quantity - a.quantity),
    })),
    payments,
    orders: orderLines.sort((a, b) => b.sold_on.localeCompare(a.sold_on) || Number(b.key) - Number(a.key)),
  };
}
