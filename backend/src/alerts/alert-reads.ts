import type { Pool } from 'pg';

/** Gravada na primeira leitura do usuário: o que já estava na tela começa como lido. */
export const SEED_SIGNATURE = '__seed__';
/** Leituras antigas não servem mais (o alerta já mudou de assinatura): limpa depois disso. */
export const ALERT_READ_RETENTION_DAYS = 90;
/** Itens mostrados no histórico (os mais recentes). */
export const ALERT_HISTORY_LIMIT = 50;

/** Ponto limpo/lido: a assinatura e, para o histórico, o texto que ele tinha na hora. */
export interface AlertReadItem {
  signature: string;
  label?: string | null;
  detail?: string | null;
  value?: string | null;
}

export interface AlertHistoryItem {
  signature: string;
  label: string;
  detail: string | null;
  value: string | null;
  readAt: string;
}

export interface AlertReads {
  /** seeded = o usuário já passou pela primeira marcação (todos os alertas da época como lidos). */
  list(userId: string): Promise<{ signatures: string[]; seeded: boolean; history: AlertHistoryItem[] }>;
  mark(userId: string, items: AlertReadItem[]): Promise<void>;
}

export function createPgAlertReads(db: Pick<Pool, 'query'>): AlertReads {
  return {
    async list(userId) {
      const { rows } = await db.query<{
        signature: string;
        label: string | null;
        detail: string | null;
        value: string | null;
        read_at: Date | string;
      }>(
        'select signature, label, detail, value, read_at from hub.alert_reads where user_id = $1 order by read_at desc',
        [userId],
      );
      const signatures = rows.map((row) => row.signature).filter((signature) => signature !== SEED_SIGNATURE);
      const history = rows
        .filter((row) => row.signature !== SEED_SIGNATURE && row.label)
        .slice(0, ALERT_HISTORY_LIMIT)
        .map((row) => ({
          signature: row.signature,
          label: row.label!,
          detail: row.detail,
          value: row.value,
          readAt: new Date(row.read_at).toISOString(),
        }));
      return { signatures, seeded: rows.some((row) => row.signature === SEED_SIGNATURE), history };
    },

    async mark(userId, items) {
      // Repetida na mesma chamada: vale a última.
      const unique = [...new Map(items.map((item) => [item.signature, item])).values()];
      if (unique.length === 0) return;
      await db.query(
        `insert into hub.alert_reads (user_id, signature, label, detail, value)
         select $1, i.signature, i.label, i.detail, i.value
           from jsonb_to_recordset($2::jsonb) as i(signature text, label text, detail text, value text)
         on conflict (user_id, signature) do update
           set read_at = now(),
               label = coalesce(excluded.label, hub.alert_reads.label),
               detail = coalesce(excluded.detail, hub.alert_reads.detail),
               value = coalesce(excluded.value, hub.alert_reads.value)`,
        [
          userId,
          JSON.stringify(
            unique.map((item) => ({
              signature: item.signature,
              label: item.label ?? null,
              detail: item.detail ?? null,
              value: item.value ?? null,
            })),
          ),
        ],
      );
      await db.query(
        `delete from hub.alert_reads
          where user_id = $1 and signature <> $2 and read_at < now() - ($3::int * interval '1 day')`,
        [userId, SEED_SIGNATURE, ALERT_READ_RETENTION_DAYS],
      );
    },
  };
}
