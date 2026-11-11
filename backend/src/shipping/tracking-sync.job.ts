import type { Pool } from 'pg';
import { enqueueBroadcast, firstName, onlyDigits } from '../broadcasts/broadcasts.js';
import type { Rpc } from '../db/rpc.js';
import type { JobContext, JobHandler } from '../jobs/worker.js';
import type { MelhorEnvioShippingClient } from '../melhor-envio/melhor-envio.client.js';
import { carrierLabel, extractTracking, type Quote } from './carrier.js';
import type { ShippingRepository } from './shipping.repository.js';

export const TRACKING_SYNC_JOB = 'shipping.tracking_sync';

/** Mesmos horários do fluxo "[ Schedule ] - Atualiza diáriamente status de pedido". */
export const TRACKING_SYNC_CRONS = ['0 8-20 * * 1-6', '0 0,6 * * 1-6', '0 */6 * * 0'];

/** Máximo da função do banco por chamada. */
const BATCH_LIMIT = 100;
/** Trava de segurança: até 2.000 envios por execução. */
const MAX_BATCHES = 20;

/** Pedidos que já mandaram "sem rastreio" e ainda esperam o código. */
export async function shipmentsAwaitingTracking(db: Pick<Pool, 'query'>, orderIds: string[]) {
  if (orderIds.length === 0) return [];
  const { rows } = await db.query(
    `select sale_order_id::text, melhor_envio_order_id, selected_quote
       from hub.shipments
      where stage = 'saved' and tracking_code is null and melhor_envio_order_id = any($1::text[])`,
    [orderIds],
  );
  return rows as Array<{ sale_order_id: string; melhor_envio_order_id: string; selected_quote: Quote | null }>;
}

export function createTrackingSyncHandler({
  rpc,
  db,
  melhorEnvio,
  shippingRepo,
  /** Liga a mensagem rastreio_disponivel (precisa do template aprovado na Meta). */
  notifyTrackingAvailable,
}: {
  rpc: Rpc;
  db: Pick<Pool, 'query'>;
  melhorEnvio: Pick<MelhorEnvioShippingClient, 'tracking'>;
  shippingRepo: Pick<ShippingRepository, 'context'>;
  notifyTrackingAvailable: boolean;
}): JobHandler {
  return async (_payload, { enqueue }) => {
    const seen = new Set<string>();
    const applied: unknown[] = [];
    let notified = 0;

    // A função devolve primeiro quem foi conferido há mais tempo e cada conferência atualiza
    // essa data: a próxima chamada já traz o lote seguinte. Para quando só vierem repetidos.
    for (let batch = 0; batch < MAX_BATCHES; batch++) {
      const candidates = ((await rpc('orders.get_melhor_envio_tracking_sync_candidates', { p_limit: BATCH_LIMIT })) ??
        []) as Array<{ melhor_envio_order_id?: string | null }>;
      const ids = [
        ...new Set(
          candidates
            .map((row) => row.melhor_envio_order_id)
            .filter((id): id is string => typeof id === 'string' && id !== '' && !seen.has(id)),
        ),
      ];
      if (ids.length === 0) break;
      ids.forEach((id) => seen.add(id));

      const tracking = await melhorEnvio.tracking(ids);
      applied.push(await rpc('orders.apply_melhor_envio_tracking_sync', { p_payload: { value: tracking, cast: 'jsonb' } }));
      notified += await saveNewTrackingCodes(ids, tracking, enqueue);
      if (candidates.length < BATCH_LIMIT) break;
    }

    if (seen.size === 0) return { checked: 0, message: 'Nenhum envio ativo para sincronizar.' };
    return { checked: seen.size, notified, apply_result: applied };
  };

  /** Grava o código de quem esperava rastreio e avisa o cliente; devolve quantos foram avisados. */
  async function saveNewTrackingCodes(
    ids: string[],
    tracking: Record<string, Record<string, unknown>>,
    enqueue: JobContext['enqueue'],
  ) {
    let notified = 0;
    for (const shipment of await shipmentsAwaitingTracking(db, ids)) {
      const { code } = extractTracking(null, tracking, shipment.melhor_envio_order_id);
      if (!code) continue;
      await db.query('update hub.shipments set tracking_code = $2, updated_at = now() where sale_order_id = $1::bigint', [
        shipment.sale_order_id,
        code,
      ]);
      if (!notifyTrackingAvailable) continue;
      const client = (await shippingRepo.context(shipment.sale_order_id))?.client;
      if (!onlyDigits(client?.phone)) continue;
      await enqueueBroadcast(
        enqueue,
        'rastreio_disponivel',
        {
          phone: String(client?.phone),
          name: firstName(client?.full_name),
          sale_order_id: shipment.sale_order_id,
          tracking_code: code,
          carrier: carrierLabel(shipment.selected_quote ?? {}),
        },
        shipment.sale_order_id,
      );
      notified++;
    }
    return notified;
  }
}
