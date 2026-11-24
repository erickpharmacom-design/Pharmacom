import type { JobHandler } from '../jobs/worker.js';
import { PermanentJobError } from '../jobs/worker.js';
import type { JobQueue } from '../jobs/job-queue.js';

/** Motivos aceitos pela rota /broadcasts/<reason> da Hyperflow. */
export const BROADCAST_REASONS = [
  'pagamento_aprovado',
  'pagamento_aprovado_sem_rastreio',
  'rastreio_disponivel',
  'aviso_reposicao',
  'venda_manual_cadastro',
  'venda_manual_confirmar_endereco',
  'pagamento_contestado',
  'enviar_carrinho',
  'validar_endereco',
  'link_pagamento',
  // Lembrete de fiado: só para o proprietário (o cliente não recebe nada, RN-36).
  'lembrete_fiado',
  // Campanha por segmento (CRM): template de Marketing escolhido na campanha.
  'campanha_segmento',
] as const;

export type BroadcastReason = (typeof BROADCAST_REASONS)[number];

export const BROADCAST_JOB = 'broadcast.send';

export interface BroadcastConfig {
  /** Base das rotas, ex.: https://runtime.hyperflowapis.global/api/xxx/broadcasts */
  baseUrl: string;
  clientId: string | null;
  clientSecret: string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const onlyDigits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
export const firstName = (value: unknown) => String(value ?? '').trim().split(/\s+/)[0] ?? '';

/**
 * Agenda a mensagem. A chave evita mandar duas vezes a mesma mensagem do mesmo pedido
 * (ex.: webhook reenviado). Sem chave, toda chamada gera um envio.
 */
export function enqueueBroadcast(
  enqueue: JobQueue['enqueue'],
  reason: BroadcastReason,
  body: Record<string, unknown> & { phone: string },
  dedupeKey?: string,
) {
  return enqueue(
    BROADCAST_JOB,
    { reason, body: { ...body, phone: onlyDigits(body.phone) } },
    { dedupeKey: dedupeKey ? `broadcast:${reason}:${dedupeKey}` : undefined, maxAttempts: 10 },
  );
}

/** Erro de validação do disparo (não adianta tentar de novo). */
export class InvalidBroadcastError extends Error {}

export type BroadcastSender = (reason: BroadcastReason, body: Record<string, unknown> & { phone: string }) => Promise<void>;

/** Chama /broadcasts/<reason> na Hyperflow agora. Usado direto pelas ações do painel e pela fila. */
export function createBroadcastSender(config: BroadcastConfig): BroadcastSender {
  return async (reason, rawBody) => {
    if (!(BROADCAST_REASONS as readonly string[]).includes(reason)) {
      throw new InvalidBroadcastError(`Motivo de mensagem desconhecido: ${reason}`);
    }
    const phone = onlyDigits(rawBody.phone);
    if (phone.length < 10) throw new InvalidBroadcastError(`Telefone inválido para ${reason}`);

    // enviar_carrinho preserva o contrato do fluxo legado: nessa rota a
    // Hyperflow recebe o destinatário em user_phone, e não em phone.
    const body = (() => {
      if (reason !== 'enviar_carrinho') return { ...rawBody, phone };
      const { phone: _phone, user_phone: _userPhone, ...cart } = rawBody;
      return { user_phone: phone, ...cart };
    })();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 15_000);
    try {
      const response = await (config.fetch ?? globalThis.fetch)(`${config.baseUrl.replace(/\/+$/, '')}/${reason}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.clientId ? { client_id: config.clientId } : {}),
          ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      // Qualquer resposta fora de 2xx: a Hyperflow não enviou.
      if (!response.ok) throw new Error(`Hyperflow respondeu ${response.status} em /broadcasts/${reason}`);
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createBroadcastHandler(config: BroadcastConfig | null): JobHandler {
  const send = config ? createBroadcastSender(config) : null;
  return async (payload) => {
    if (!send) throw new Error('HYPERFLOW_BROADCAST_URL não configurada');
    try {
      await send(String(payload.reason ?? '') as BroadcastReason, (payload.body ?? {}) as Record<string, unknown> & { phone: string });
    } catch (error) {
      if (error instanceof InvalidBroadcastError) throw new PermanentJobError(error.message);
      throw error;
    }
    return { sent: true };
  };
}
