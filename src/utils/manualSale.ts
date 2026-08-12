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

export const parseManualSaleShippingValue = (value: string): number => {
  const cents = Number.parseInt(value || '0', 10);
  const parsed = cents / 100;

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('Informe um valor de frete maior que zero.');
  }

  return roundCurrency(parsed);
};

export const normalizeManualSaleSellerId = (
  sellerId: string | number | undefined
): number | string | undefined => {
  if (sellerId == null) return undefined;
  if (typeof sellerId === 'string') {
    const normalized = sellerId.trim();
    if (!normalized) return undefined;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : normalized;
  }

  return Number.isFinite(sellerId) ? sellerId : undefined;
};

export const isCompleteManualSaleAddress = (address: {
  zipCode?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
} | undefined): boolean => Boolean(
  address
  && address.zipCode?.replace(/\D/g, '').length === 8
  && address.street?.trim()
  && address.number?.trim()
  && address.neighborhood?.trim()
  && address.city?.trim()
  && /^[A-Z]{2}$/i.test(address.state?.trim() ?? '')
);

export const calculateManualSaleGrandTotal = (
  productTotal: number,
  shippingValue: number,
  insuranceValue: number
): number => roundCurrency(
  Math.max(0, productTotal) + Math.max(0, shippingValue) + Math.max(0, insuranceValue)
);

export const calculateManualSaleInsurance = (baseValue: number): number =>
  roundCurrency(Math.max(0, baseValue) * MANUAL_SALE_INSURANCE_RATE);

export const buildManualSaleInsuranceFields = (
  includeInsurance: boolean,
  baseValue?: number
): Record<'insurance_base_value' | 'insurance_rate' | 'insurance_value', number> => {
  if (!includeInsurance || baseValue == null) {
    return {
      insurance_base_value: 0,
      insurance_rate: 0,
      insurance_value: 0,
    };
  }

  const insuranceValue = calculateManualSaleInsurance(baseValue);

  return {
    // The manual-sale API persists this legacy field as the insurance charge.
    insurance_base_value: insuranceValue,
    insurance_rate: 15,
    insurance_value: insuranceValue,
  };
};
