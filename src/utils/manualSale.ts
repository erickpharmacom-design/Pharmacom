import type { CatalogDiscount } from '@/services/catalog.service';

export interface ManualSaleLine {
  price: number;
  quantity: number;
}

export interface ManualSaleTotals {
  subtotal: number;
  discount: number;
  total: number;
}

const roundCurrency = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export const MANUAL_SALE_INSURANCE_RATE = 0.15;

export const calculateManualSaleTotals = (
  lines: ManualSaleLine[],
  discount?: CatalogDiscount
): ManualSaleTotals => {
  const subtotal = roundCurrency(
    lines.reduce(
      (sum, line) => sum + Math.max(0, line.price) * Math.max(1, Math.floor(line.quantity)),
      0
    )
  );

  const requestedDiscount = discount
    ? discount.type === 'percentage'
      ? subtotal * (discount.value / 100)
      : discount.value
    : 0;
  const discountAmount = roundCurrency(Math.min(subtotal, Math.max(0, requestedDiscount)));

  return {
    subtotal,
    discount: discountAmount,
    total: roundCurrency(Math.max(0, subtotal - discountAmount)),
  };
};

export const parseManualSaleDiscount = (
  enabled: boolean,
  type: CatalogDiscount['type'],
  value: string
): CatalogDiscount | undefined => {
  if (!enabled) return undefined;

  const parsed = type === 'fixed'
    ? Number.parseInt(value || '0', 10) / 100
    : Number.parseFloat(value.replace(',', '.'));

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('Informe um desconto maior que zero.');
  }
  if (type === 'percentage' && parsed >= 100) {
    throw new Error('O desconto percentual deve ser menor que 100%.');
  }

  return { type, value: parsed };
};

export const normalizeManualPercentageInput = (value: string): string => {
  const normalized = value.replace(',', '.').replace(/[^\d.]/g, '');
  const [integerPart = '', ...decimalParts] = normalized.split('.');
  const decimalPart = decimalParts.join('').slice(0, 2);

  return decimalParts.length > 0 ? `${integerPart}.${decimalPart}` : integerPart;
};

export const parseManualSaleInsuranceBase = (value: string): number => {
  const cents = Number.parseInt(value || '0', 10);
  const parsed = cents / 100;

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('Informe o valor total usado no cálculo do seguro.');
  }

  return roundCurrency(parsed);
};

export const calculateManualSaleInsurance = (baseValue: number): number =>
  roundCurrency(Math.max(0, baseValue) * MANUAL_SALE_INSURANCE_RATE);
