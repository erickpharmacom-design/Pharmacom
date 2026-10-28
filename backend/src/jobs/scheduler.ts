import { Cron } from 'croner';
import type { JobQueue } from './job-queue.js';

export interface Schedule {
  /** Tipo da tarefa criada a cada disparo. */
  kind: string;
  /** Expressão cron (minuto hora dia mês dia-da-semana), no fuso de São Paulo. */
  cron: string;
  payload?: Record<string, unknown>;
}

export const TIMEZONE = 'America/Sao_Paulo';

// A rotina só cria a tarefa; quem executa é o worker (com tentativas e registro no banco).
// A chave por horário evita duplicar a execução se houver reinício ou mais de um processo.
export function startScheduler(
  schedules: Schedule[],
  queue: Pick<JobQueue, 'enqueue'>,
  log: { error(obj: object, msg: string): void },
) {
  const jobs = schedules.map(
    ({ kind, cron, payload = {} }) =>
      new Cron(cron, { timezone: TIMEZONE, protect: true }, async (self: Cron) => {
        const slot = (self.currentRun() ?? new Date()).toISOString().slice(0, 16);
        try {
          await queue.enqueue(kind, { ...payload, scheduled_for: slot }, { dedupeKey: `schedule:${kind}:${slot}` });
        } catch (error) {
          log.error({ err: error, kind }, 'falha ao agendar tarefa');
        }
      }),
  );
  return { stop: () => jobs.forEach((job) => job.stop()) };
}
