import type { Rpc } from '../db/rpc.js';
import type { JobHandler } from '../jobs/worker.js';

export const PARTNER_CYCLES_JOB = 'partners.renew_cycles';
/** Todo dia 00h10: quem venceu ontem já amanhece no ciclo novo. */
export const PARTNER_CYCLES_CRON = '10 0 * * *';

// Virada do ciclo mensal da permuta (contacts.renew_partner_agreements): mesmo valor combinado,
// vencimento um mês depois e nada pago ainda. Idempotente: quem já virou não vira de novo.
export function createPartnerCyclesHandler({ rpc }: { rpc: Rpc }): JobHandler {
  return async () => rpc('contacts.renew_partner_agreements');
}
