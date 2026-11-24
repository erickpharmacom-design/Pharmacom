import type { BroadcastSender } from '../broadcasts/broadcasts.js';
import { InvalidBroadcastError } from '../broadcasts/broadcasts.js';
import type { JobQueue } from '../jobs/job-queue.js';
import type { JobHandler } from '../jobs/worker.js';
import { PermanentJobError } from '../jobs/worker.js';
import type { CrmRepository } from './crm.repository.js';
import { insideContactWindow, nextContactWindowStart, SEGMENT_NAME, todayInSaoPaulo, type SegmentOrNone } from './segments.js';

/** Classificação diária, de madrugada (horário de São Paulo), depois das vendas do dia anterior. */
export const CRM_SEGMENTS_JOB = 'crm.compute_segments';
export const CRM_SEGMENTS_CRON = '15 5 * * *';

export const CRM_CAMPAIGN_SEND_JOB = 'crm.campaign_send';

export function createSegmentsHandler({ repo, now = () => new Date() }: { repo: Pick<CrmRepository, 'computeSegments'>; now?: () => Date }): JobHandler {
  return async (payload) => {
    const date = typeof payload.reference_date === 'string' ? payload.reference_date : todayInSaoPaulo(now());
    return repo.computeSegments(date, 'schedule', null);
  };
}

/** Uma tarefa por destinatário: a fila cuida das tentativas e a chave impede envio duplicado. */
export function enqueueCampaignRecipients(enqueue: JobQueue['enqueue'], campaignId: number, recipientIds: number[]) {
  return Promise.all(
    recipientIds.map((recipientId) =>
      enqueue(CRM_CAMPAIGN_SEND_JOB, { recipient_id: recipientId, campaign_id: campaignId }, { dedupeKey: `crm-campaign:${campaignId}:${recipientId}`, maxAttempts: 5 }),
    ),
  );
}

export interface CampaignSendOptions {
  repo: Pick<CrmRepository, 'recipientForSend' | 'markRecipient' | 'finishCampaignIfDone'>;
  /** null = disparo de campanha desligado (CAMPAIGN_DISPATCH_ENABLED ou Hyperflow sem configurar). */
  send: BroadcastSender | null;
  now?: () => Date;
}

export function createCampaignSendHandler({ repo, send, now = () => new Date() }: CampaignSendOptions): JobHandler {
  return async (payload, { job, enqueue }) => {
    const recipientId = Number(payload.recipient_id);
    const recipient = Number.isInteger(recipientId) ? await repo.recipientForSend(recipientId) : null;
    if (!recipient) throw new PermanentJobError('Destinatário de campanha não encontrado');
    // Campanha cancelada ou destinatário já resolvido: nada a fazer (nunca envia duas vezes).
    if (recipient.status !== 'queued' || recipient.campaign_status !== 'sending') return { skipped: recipient.status };
    if (recipient.consent === 'opt_out') {
      await repo.markRecipient(recipient.id, 'skipped', { skipReason: 'opt_out' });
      await repo.finishCampaignIfDone(recipient.campaign_id);
      return { skipped: 'opt_out' };
    }
    if (!send) {
      const reason = 'Disparo de campanhas desligado (CAMPAIGN_DISPATCH_ENABLED)';
      await repo.markRecipient(recipient.id, 'failed', { error: reason });
      await repo.finishCampaignIfDone(recipient.campaign_id);
      throw new PermanentJobError(reason);
    }

    // Fora da janela de contato: reagenda para o próximo início, sem gastar tentativa.
    const current = now();
    if (!insideContactWindow(current)) {
      const runAt = nextContactWindowStart(current);
      await enqueue(
        CRM_CAMPAIGN_SEND_JOB,
        { recipient_id: recipient.id, campaign_id: recipient.campaign_id },
        { dedupeKey: `crm-campaign:${recipient.campaign_id}:${recipient.id}:${runAt.toISOString().slice(0, 10)}`, runAt, maxAttempts: 5 },
      );
      return { deferred_to: runAt.toISOString() };
    }

    try {
      await send('campanha_segmento', {
        phone: recipient.phone,
        nome: recipient.name,
        primeiro_nome: recipient.name.trim().split(/\s+/)[0] ?? '',
        segmento: SEGMENT_NAME[(recipient.segment ?? 'none') as SegmentOrNone],
        campanha_id: recipient.campaign_id,
        campanha: recipient.campaign_name,
        categoria: recipient.category,
        template: recipient.template_name,
        idioma: recipient.template_language,
        variaveis: recipient.variables,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const lastAttempt = error instanceof InvalidBroadcastError || job.attempts >= job.maxAttempts;
      // Última tentativa: o destinatário fica como falha e a campanha pode terminar.
      if (lastAttempt) {
        await repo.markRecipient(recipient.id, 'failed', { error: message.slice(0, 500) });
        await repo.finishCampaignIfDone(recipient.campaign_id);
      }
      if (error instanceof InvalidBroadcastError) throw new PermanentJobError(message);
      throw error;
    }
    await repo.markRecipient(recipient.id, 'sent', {});
    await repo.finishCampaignIfDone(recipient.campaign_id);
    return { sent: true };
  };
}
