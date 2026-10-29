// Regra padrão, igual à do backend (backend/src/shipping/carrier.ts): vale enquanto a tela Envios
// não carregou ou para estado sem configuração.
export const CARRIERS = ['jadlog', 'loggi', 'correios', 'jt'] as const;
export type Carrier = (typeof CARRIERS)[number];

export const CARRIER_LABELS: Record<Carrier, string> = {
  jadlog: 'Jadlog',
  loggi: 'Loggi',
  correios: 'Correios',
  jt: 'J&T Express',
};

/** Estados em que a regra padrão manda pela Jadlog. */
export const JADLOG_STATES = new Set([
  'RJ', 'MG', 'GO', 'MT', 'TO', 'BA', 'PI', 'MA', 'PA', 'RO', 'AM', 'AC', 'RR', 'AP', 'CE', 'RN',
]);

/**
 * Transportadora da UF de entrega: a configurada na tela Envios ou, sem ela, a regra padrão.
 * Sem UF válida, nenhuma.
 */
export const suggestCarrier = (
  state: string | null | undefined,
  configured?: ReadonlyMap<string, Carrier>
): Carrier | null => {
  const uf = String(state ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) return null;
  return configured?.get(uf) ?? (JADLOG_STATES.has(uf) ? 'jadlog' : 'loggi');
};
