// Calculadora do "Enviar ao cliente": prevê o que o checkout do WhatsApp vai cobrar.
// Espelha orders.prepare_abacatepay_payment: seguro = 15% de (produtos + frete); o desconto
// vale sobre produtos + frete + seguro e só no PIX (no cartão o checkout cobra produtos + frete).
// O fluxo do WhatsApp não tem frete/seguro grátis: eles viram um desconto fixo somado ao do vendedor.
// Lógica pura (sem imports de runtime), testada em tests/cartQuote.test.mjs.

export const INSURANCE_PERCENT = 15;

export interface CartDiscountInput {
  type: 'percentage' | 'fixed';
  value: number;
}

export interface CartQuoteInput {
  subtotal: number;
  /** Frete da cidade do cliente; null = ainda não se sabe. */
  shipping: number | null;
  includeInsurance: boolean;
  freeShipping: boolean;
  freeInsurance: boolean;
  discount: CartDiscountInput | null;
}

export interface CartQuote {
  subtotal: number;
  shipping: number | null;
  insurance: number;
  /** Produtos + frete + seguro (base do desconto no checkout). */
  gross: number;
  sellerDiscount: number;
  freeShippingDiscount: number;
  freeInsuranceDiscount: number;
  totalDiscount: number;
  totalPix: number;
  /** No cartão o checkout não aplica desconto nem cobra seguro. */
  totalCard: number;
  /** O que vai para o WhatsApp; null = sem desconto. */
  sentDiscount: CartDiscountInput | null;
  /** Frete grátis pedido sem saber o frete: não dá para enviar. */
  missingShipping: boolean;
}

const round = (value: number) => Math.round(value * 100) / 100;

export const computeCartQuote = (input: CartQuoteInput): CartQuote => {
  const subtotal = round(Math.max(0, input.subtotal));
  const shipping = input.shipping === null ? null : round(Math.max(0, input.shipping));
  const knownShipping = shipping ?? 0;
  // Seguro grátis só existe com seguro incluído.
  const includeInsurance = input.includeInsurance || input.freeInsurance;
  const insurance = includeInsurance ? round((subtotal + knownShipping) * (INSURANCE_PERCENT / 100)) : 0;
  const gross = round(subtotal + knownShipping + insurance);

  const discount = input.discount && input.discount.value > 0 ? input.discount : null;
  const sellerDiscount = !discount
    ? 0
    : discount.type === 'percentage'
      ? round(gross * (discount.value / 100))
      : round(discount.value);
  const freeShippingDiscount = input.freeShipping ? knownShipping : 0;
  const freeInsuranceDiscount = input.freeInsurance ? insurance : 0;
  const totalDiscount = Math.min(gross, round(sellerDiscount + freeShippingDiscount + freeInsuranceDiscount));

  const giveaway = input.freeShipping || input.freeInsurance;
  let sentDiscount: CartDiscountInput | null = null;
  if (giveaway) {
    sentDiscount = totalDiscount > 0 ? { type: 'fixed', value: totalDiscount } : null;
  } else if (discount) {
    sentDiscount = { type: discount.type, value: discount.value };
  }

  return {
    subtotal,
    shipping,
    insurance,
    gross,
    sellerDiscount,
    freeShippingDiscount,
    freeInsuranceDiscount,
    totalDiscount,
    totalPix: round(gross - totalDiscount),
    totalCard: round(subtotal + knownShipping),
    sentDiscount,
    missingShipping: input.freeShipping && shipping === null
  };
};
