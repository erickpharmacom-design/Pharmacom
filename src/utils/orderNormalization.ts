const TRACKING_CONTAINER_KEYS = [
  'tracking',
  'shipment',
  'shipping',
  'delivery',
  'order_tracking',
  'data',
] as const;

export const findTrackingValue = (value: unknown, keys: readonly string[]): string | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTrackingValue(item, keys);
      if (found) return found;
    }
    return null;
  }
  if (typeof value !== 'object') return null;

  const record = value as Record<string, unknown>;
  for (const key of keys) {
    const field = record[key];
    if (typeof field === 'string' && field.trim()) return field.trim();
  }

  for (const containerKey of TRACKING_CONTAINER_KEYS) {
    if (!(containerKey in record)) continue;
    const found = findTrackingValue(record[containerKey], keys);
    if (found) return found;
  }

  return null;
};

export const getExplicitDiscountSource = (
  order: Record<string, unknown>
): unknown => order.discount ?? order.discount_value ?? order.discount_amount;

interface OrderDiscountValues {
  explicitDiscount: number | null;
  subtotal: number;
  shippingValue: number;
  insuranceValue: number;
  paymentFeeValue: number;
  totalAmount: number;
}

export const resolveOrderDiscount = ({
  explicitDiscount,
  subtotal,
  shippingValue,
  insuranceValue,
  paymentFeeValue,
  totalAmount,
}: OrderDiscountValues): number => {
  if (explicitDiscount !== null && explicitDiscount > 0) return explicitDiscount;

  const inferredDiscount = subtotal + shippingValue + insuranceValue + paymentFeeValue - totalAmount;
  return Math.max(0, Math.round(inferredDiscount * 100) / 100);
};

interface OrderFinalAmountValues {
  subtotal: number;
  discount: number;
  shippingValue: number;
  insuranceValue: number;
  paymentFeeValue: number;
}

export const calculateOrderFinalAmount = ({
  subtotal,
  discount,
  shippingValue,
  insuranceValue,
  paymentFeeValue,
}: OrderFinalAmountValues): number => {
  const finalAmount = subtotal - discount + shippingValue + insuranceValue + paymentFeeValue;
  return Math.max(0, Math.round(finalAmount * 100) / 100);
};
