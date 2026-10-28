import type { Pool } from 'pg';

export interface Job {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
}

export interface EnqueueOptions {
  /** Mesma chave = mesma tarefa: a segunda inserção é ignorada. */
  dedupeKey?: string;
  runAt?: Date;
  maxAttempts?: number;
}

export interface JobQueue {
  /** Id da tarefa criada; null se já existia uma com a mesma dedupeKey. */
  enqueue(kind: string, payload: Record<string, unknown>, options?: EnqueueOptions): Promise<string | null>;
  /** Pega a próxima tarefa pronta, travando-a para este processo. */
  claim(): Promise<Job | null>;
  complete(id: string, result?: unknown): Promise<void>;
  /** Agenda nova tentativa (ou marca como falha definitiva ao esgotar as tentativas). */
  fail(id: string, error: string, retryInMs: number): Promise<'retry' | 'failed'>;
  /** Falha definitiva, sem novas tentativas (dado inválido, pedido inexistente...). */
  failPermanently(id: string, error: string): Promise<void>;
  /** Devolve à fila tarefas travadas por um processo que morreu no meio. */
  releaseStale(olderThanMs: number): Promise<number>;
  /**
   * Reabre a tarefa que falhou de vez (tentativas zeradas). Não mexe em tarefa pendente,
   * rodando ou concluída; devolve o estado encontrado e o último erro.
   */
  retry(dedupeKey: string): Promise<RetryOutcome>;
}

export type RetryOutcome =
  | { status: 'requeued'; lastError: string | null }
  | { status: 'pending' | 'running' | 'done'; lastError: string | null }
  | { status: 'missing'; lastError: null };

const MAX_ERROR_LENGTH = 4_000;

interface JobRow {
  id: string;
  kind: string;
  payload: Record<string, unknown> | null;
  attempts: number;
  max_attempts: number;
}

export function createPgJobQueue(db: Pick<Pool, 'query'>): JobQueue {
  return {
    async enqueue(kind, payload, { dedupeKey, runAt, maxAttempts } = {}) {
      const { rows } = await db.query(
        `insert into hub.jobs (kind, payload, dedupe_key, run_at, max_attempts)
         values ($1, $2::jsonb, $3, coalesce($4::timestamptz, now()), coalesce($5, 8))
         on conflict (dedupe_key) do nothing
         returning id`,
        [kind, JSON.stringify(payload), dedupeKey ?? null, runAt?.toISOString() ?? null, maxAttempts ?? null],
      );
      return rows[0] ? String(rows[0].id) : null;
    },

    async claim() {
      // skip locked: dois processos nunca pegam a mesma tarefa.
      const { rows } = await db.query<JobRow>(
        `update hub.jobs
            set status = 'running', locked_at = now(), attempts = attempts + 1, updated_at = now()
          where id = (
            select id from hub.jobs
             where status = 'pending' and run_at <= now()
             order by run_at, id
             for update skip locked
             limit 1
          )
          returning id, kind, payload, attempts, max_attempts`,
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        kind: row.kind,
        payload: row.payload ?? {},
        attempts: row.attempts,
        maxAttempts: row.max_attempts,
      };
    },

    async complete(id, result) {
      await db.query(
        `update hub.jobs
            set status = 'done', locked_at = null, last_error = null, result = $2::jsonb, updated_at = now()
          where id = $1`,
        [id, result === undefined ? null : JSON.stringify(result)],
      );
    },

    async fail(id, error, retryInMs) {
      const { rows } = await db.query(
        `update hub.jobs
            set status = case when attempts >= max_attempts then 'failed' else 'pending' end,
                run_at = now() + ($3::double precision * interval '1 millisecond'),
                locked_at = null,
                last_error = $2,
                updated_at = now()
          where id = $1
          returning status`,
        [id, error.slice(0, MAX_ERROR_LENGTH), retryInMs],
      );
      return rows[0]?.status === 'failed' ? 'failed' : 'retry';
    },

    async failPermanently(id, error) {
      await db.query(
        `update hub.jobs
            set status = 'failed', locked_at = null, last_error = $2, updated_at = now()
          where id = $1`,
        [id, error.slice(0, MAX_ERROR_LENGTH)],
      );
    },

    async retry(dedupeKey) {
      const reopened = await db.query<{ last_error: string | null }>(
        `update hub.jobs
            set status = 'pending', attempts = 0, run_at = now(), locked_at = null, updated_at = now()
          where dedupe_key = $1 and status = 'failed'
          returning last_error`,
        [dedupeKey],
      );
      if (reopened.rows[0]) return { status: 'requeued', lastError: reopened.rows[0].last_error };
      const { rows } = await db.query<{ status: 'pending' | 'running' | 'done'; last_error: string | null }>(
        'select status, last_error from hub.jobs where dedupe_key = $1',
        [dedupeKey],
      );
      return rows[0] ? { status: rows[0].status, lastError: rows[0].last_error } : { status: 'missing', lastError: null };
    },

    async releaseStale(olderThanMs) {
      const { rowCount } = await db.query(
        `update hub.jobs
            set status = 'pending', locked_at = null, updated_at = now(),
                last_error = coalesce(last_error, 'interrompida (processo reiniciado)')
          where status = 'running'
            and locked_at < now() - ($1::double precision * interval '1 millisecond')`,
        [olderThanMs],
      );
      return rowCount ?? 0;
    },
  };
}
