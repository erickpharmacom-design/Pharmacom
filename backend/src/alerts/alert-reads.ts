import type { Pool } from 'pg';

/** Gravada na primeira leitura do usuário: o que já estava na tela começa como lido. */
export const SEED_SIGNATURE = '__seed__';
/** Leituras antigas não servem mais (o alerta já mudou de assinatura): limpa depois disso. */
export const ALERT_READ_RETENTION_DAYS = 90;

export interface AlertReads {
  /** seeded = o usuário já passou pela primeira marcação (todos os alertas da época como lidos). */
  list(userId: string): Promise<{ signatures: string[]; seeded: boolean }>;
  mark(userId: string, signatures: string[]): Promise<void>;
}

export function createPgAlertReads(db: Pick<Pool, 'query'>): AlertReads {
  return {
    async list(userId) {
      const { rows } = await db.query<{ signature: string }>(
        'select signature from hub.alert_reads where user_id = $1',
        [userId],
      );
      const all = rows.map((row) => row.signature);
      return { signatures: all.filter((signature) => signature !== SEED_SIGNATURE), seeded: all.includes(SEED_SIGNATURE) };
    },

    async mark(userId, signatures) {
      const unique = [...new Set(signatures)];
      if (unique.length === 0) return;
      await db.query(
        `insert into hub.alert_reads (user_id, signature)
         select $1, unnest($2::text[])
         on conflict (user_id, signature) do update set read_at = now()`,
        [userId, unique],
      );
      await db.query(
        `delete from hub.alert_reads
          where user_id = $1 and signature <> $2 and read_at < now() - ($3::int * interval '1 day')`,
        [userId, SEED_SIGNATURE, ALERT_READ_RETENTION_DAYS],
      );
    },
  };
}
