import { enqueueBroadcast, firstName, onlyDigits } from '../broadcasts/broadcasts.js';
import type { Rpc } from '../db/rpc.js';
import type { JobHandler } from '../jobs/worker.js';

export const REPLENISHMENT_JOB = 'reminders.replenishment';
/** Todo dia às 10h (o fluxo da Hyperflow rodava às 13h UTC). */
export const REPLENISHMENT_CRON = '0 10 * * *';

interface ReminderRow {
  telefone_cliente?: string | null;
  nome_produto?: string | null;
  nome_completo?: string | null;
  nome_cliente?: string | null;
}

// Portado de "[ API ] - Aviso de Reposição de Produto". Cada cliente recebe o próprio produto
// (o fluxo antigo mandava o produto da primeira linha para todos).
export function createReplenishmentHandler({ rpc, today = () => new Date() }: { rpc: Rpc; today?: () => Date }): JobHandler {
  return async (_payload, { enqueue }) => {
    const rows = ((await rpc('orders.api_list_replenishment_reminders')) ?? []) as ReminderRow[];
    const day = today().toISOString().slice(0, 10);

    let queued = 0;
    for (const row of Array.isArray(rows) ? rows : []) {
      const phone = onlyDigits(row.telefone_cliente);
      const product = String(row.nome_produto ?? '').trim();
      if (phone.length < 10 || !product) continue;
      // Um aviso por cliente e produto por dia, mesmo que a rotina rode de novo.
      const created = await enqueueBroadcast(
        enqueue,
        'aviso_reposicao',
        { phone, name: firstName(row.nome_completo ?? row.nome_cliente), product_name: product },
        `${day}:${phone}:${product}`,
      );
      if (created) queued++;
    }
    return { reminders: rows.length, queued };
  };
}
