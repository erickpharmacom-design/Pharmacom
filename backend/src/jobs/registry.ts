import type { Pool } from 'pg';
import { BROADCAST_JOB, createBroadcastHandler, createBroadcastSender } from '../broadcasts/broadcasts.js';
import { createCampaignSendHandler, createSegmentsHandler, CRM_CAMPAIGN_SEND_JOB, CRM_SEGMENTS_CRON, CRM_SEGMENTS_JOB } from '../crm/crm.jobs.js';
import { createPgCrmRepository } from '../crm/crm.repository.js';
import type { Config } from '../config.js';
import { createRpc } from '../db/rpc.js';
import { createInfinitePayClient } from '../infinitepay/infinitepay.client.js';
import { createMelhorEnvioShippingClient } from '../melhor-envio/melhor-envio.client.js';
import type { TokenStore } from '../melhor-envio/token-store.js';
import { createPgPaymentsRepository } from '../payments/payments.repository.js';
import { createProcessPaymentHandler, PROCESS_PAYMENT_JOB } from '../payments/process-payment.job.js';
import { createPartnerCyclesHandler, PARTNER_CYCLES_CRON, PARTNER_CYCLES_JOB } from '../partners/partner-cycles.job.js';
import { createPgCarrierChoices } from '../shipping/carrier-choices.js';
import { CREATE_LABEL_JOB, createLabelHandler } from '../shipping/create-label.job.js';
import { createPgStateCarriers } from '../shipping/state-carriers.js';
import { createPgShippingRepository } from '../shipping/shipping.repository.js';
import { createTrackingSyncHandler, TRACKING_SYNC_CRONS, TRACKING_SYNC_JOB } from '../shipping/tracking-sync.job.js';
import { createReplenishmentHandler, REPLENISHMENT_CRON, REPLENISHMENT_JOB } from '../reminders/replenishment.job.js';
import { createFiadoReminderHandler, FIADO_REMINDER_CRON, FIADO_REMINDER_JOB } from '../reminders/fiado-reminder.job.js';
import { listOpenFiadoDueBy } from '../finance/receivables.repository.js';
import type { Schedule } from './scheduler.js';
import type { JobHandler } from './worker.js';

export const REFRESH_MELHOR_ENVIO_TOKEN_JOB = 'melhor_envio.refresh_token';

/** Todos os tipos de tarefa que o worker sabe executar. */
export function buildHandlers({
  config,
  db,
  melhorEnvioTokens,
}: {
  config: Config;
  db: Pick<Pool, 'query'>;
  melhorEnvioTokens: TokenStore | null;
}): Record<string, JobHandler> {
  const rpc = createRpc(db);
  const handlers: Record<string, JobHandler> = {
    [BROADCAST_JOB]: createBroadcastHandler(
      config.hyperflow
        ? {
            baseUrl: config.hyperflow.broadcastUrl,
            clientId: config.hyperflow.clientId,
            clientSecret: config.hyperflow.clientSecret,
          }
        : null,
    ),
    [PROCESS_PAYMENT_JOB]: createProcessPaymentHandler({
      infinitePay: config.infinitePayHandle ? createInfinitePayClient({ handle: config.infinitePayHandle }) : null,
      repo: createPgPaymentsRepository(db),
    }),
  };

  handlers[REPLENISHMENT_JOB] = createReplenishmentHandler({ rpc });
  handlers[PARTNER_CYCLES_JOB] = createPartnerCyclesHandler({ rpc });
  const crmRepo = createPgCrmRepository(db);
  handlers[CRM_SEGMENTS_JOB] = createSegmentsHandler({ repo: crmRepo });
  handlers[CRM_CAMPAIGN_SEND_JOB] = createCampaignSendHandler({
    repo: crmRepo,
    send:
      config.campaignDispatchEnabled && config.hyperflow
        ? createBroadcastSender({
            baseUrl: config.hyperflow.broadcastUrl,
            clientId: config.hyperflow.clientId,
            clientSecret: config.hyperflow.clientSecret,
          })
        : null,
  });
  handlers[FIADO_REMINDER_JOB] = createFiadoReminderHandler({
    dueBy: (date) => listOpenFiadoDueBy(db, date),
    ownerPhones: config.fiadoReminderPhones,
  });

  if (config.melhorEnvio && melhorEnvioTokens) {
    const shippingRepo = createPgShippingRepository(db);
    const melhorEnvio = createMelhorEnvioShippingClient({
      token: () => melhorEnvioTokens.current(),
      email: config.melhorEnvio.email,
      baseUrl: config.melhorEnvio.baseUrl,
    });
    handlers[CREATE_LABEL_JOB] = createLabelHandler({
      repo: shippingRepo,
      melhorEnvio,
      fallbackEmail: config.melhorEnvio.email,
      carrierChoices: createPgCarrierChoices(db),
      // Cache próprio de 1 minuto: uma mudança na tela Envios vale para a fila em até 1 minuto.
      carrierForState: createPgStateCarriers(db).carrierFor,
    });
    handlers[TRACKING_SYNC_JOB] = createTrackingSyncHandler({
      rpc,
      db,
      melhorEnvio,
      shippingRepo,
      notifyTrackingAvailable: config.notifyTrackingAvailable,
    });
    handlers[REFRESH_MELHOR_ENVIO_TOKEN_JOB] = async () => ({ result: await melhorEnvioTokens.refreshIfNeeded() });
  }

  return handlers;
}

/** Rotinas agendadas (horário de São Paulo). */
export function buildSchedules(config: Config): Schedule[] {
  const schedules: Schedule[] = [
    { kind: REPLENISHMENT_JOB, cron: REPLENISHMENT_CRON },
    // Segmentação Ouro/Prata/Bronze do dia (snapshot diário, idempotente por data).
    { kind: CRM_SEGMENTS_JOB, cron: CRM_SEGMENTS_CRON },
    // Ciclo mensal da permuta dos parceiros (vira quem venceu).
    { kind: PARTNER_CYCLES_JOB, cron: PARTNER_CYCLES_CRON },
  ];
  // Lembrete de fiado: só com telefone do proprietário e disparo da Hyperflow configurados.
  if (config.fiadoReminderPhones.length && config.hyperflow) schedules.push({ kind: FIADO_REMINDER_JOB, cron: FIADO_REMINDER_CRON });
  if (config.melhorEnvio) {
    // Confere todo dia; só renova quando faltar menos de 15 dias para expirar.
    schedules.push({ kind: REFRESH_MELHOR_ENVIO_TOKEN_JOB, cron: '0 4 * * *' });
    for (const cron of TRACKING_SYNC_CRONS) schedules.push({ kind: TRACKING_SYNC_JOB, cron });
  }
  return schedules;
}
