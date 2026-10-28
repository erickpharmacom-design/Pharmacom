// Mesma regra do backend (backend/src/shipping/carrier.ts): mantenha as duas listas iguais.
export const CARRIERS = ['jadlog', 'loggi', 'correios'] as const;
export type Carrier = (typeof CARRIERS)[number];

export const CARRIER_LABELS: Record<Carrier, string> = {
  jadlog: 'Jadlog',
  loggi: 'Loggi',
  correios: 'Correios',
};

/** Estados em que a regra manda pela Jadlog. */
export const JADLOG_STATES = new Set([
  'RJ', 'MG', 'GO', 'MT', 'TO', 'BA', 'PI', 'MA', 'PA', 'RO', 'AM', 'AC', 'RR', 'AP', 'CE', 'RN',
]);

/** Transportadora da regra para a UF de entrega; sem UF válida, nenhuma. */
export const suggestCarrier = (state: string | null | undefined): Carrier | null => {
  const uf = String(state ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) return null;
  return JADLOG_STATES.has(uf) ? 'jadlog' : 'loggi';
};
