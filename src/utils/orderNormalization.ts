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
