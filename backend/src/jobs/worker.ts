import type { Job, JobQueue } from './job-queue.js';

export interface JobContext {
  job: Job;
  /** Cria tarefas seguintes (ex.: pagamento confirmado → etiqueta → mensagem). */
  enqueue: JobQueue['enqueue'];
}

/** Lança erro para tentar de novo; PermanentJobError para não tentar mais. */
export type JobHandler = (payload: Record<string, unknown>, context: JobContext) => Promise<unknown>;

/** Erro que outra tentativa não resolve (dado inválido, pedido inexistente...). */
export class PermanentJobError extends Error {}

interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface WorkerOptions {
  queue: JobQueue;
  handlers: Record<string, JobHandler>;
  log: Logger;
  pollIntervalMs?: number;
  /** Tarefa "running" há mais tempo que isto é considerada abandonada. */
  staleAfterMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

// Espera entre tentativas: 30 s, 1 min, 2 min, 4 min... até 1 h.
export const backoffMs = (attempt: number) => Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 60 * 60_000);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createWorker({
  queue,
  handlers,
  log,
  pollIntervalMs = 2_000,
  staleAfterMs = 10 * 60_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: WorkerOptions) {
  let running = false;
  let loop: Promise<void> | null = null;

  /** Executa uma tarefa pronta; false se a fila estava vazia. */
  const runOnce = async (): Promise<boolean> => {
    const job = await queue.claim();
    if (!job) return false;

    const handler = handlers[job.kind];
    if (!handler) {
      await queue.fail(job.id, `Tipo de tarefa desconhecido: ${job.kind}`, backoffMs(job.attempts));
      log.error({ jobId: job.id, kind: job.kind }, 'tarefa sem handler');
      return true;
    }

    try {
      const result = await handler(job.payload, { job, enqueue: queue.enqueue });
      await queue.complete(job.id, result);
      log.info({ jobId: job.id, kind: job.kind }, 'tarefa concluída');
    } catch (error) {
      if (error instanceof PermanentJobError) {
        await queue.failPermanently(job.id, message(error));
        log.error({ jobId: job.id, kind: job.kind, err: error }, 'tarefa falhou sem nova tentativa');
        return true;
      }
      const outcome = await queue.fail(job.id, message(error), backoffMs(job.attempts));
      const level = outcome === 'failed' ? 'error' : 'warn';
      log[level]({ jobId: job.id, kind: job.kind, attempt: job.attempts, err: error }, `tarefa falhou (${outcome})`);
    }
    return true;
  };

  return {
    runOnce,

    start() {
      if (running) return;
      running = true;
      loop = (async () => {
        let lastStaleCheck = 0;
        while (running) {
          try {
            if (Date.now() - lastStaleCheck > 60_000) {
              lastStaleCheck = Date.now();
              const released = await queue.releaseStale(staleAfterMs);
              if (released > 0) log.warn({ released }, 'tarefas abandonadas voltaram para a fila');
            }
            // Esvazia o que está pronto antes de dormir.
            while (running && (await runOnce()));
          } catch (error) {
            log.error({ err: error }, 'erro no worker');
          }
          if (running) await sleep(pollIntervalMs);
        }
      })();
    },

    async stop() {
      running = false;
      await loop;
    },
  };
}
