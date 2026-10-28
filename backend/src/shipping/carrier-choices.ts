import type { Pool } from 'pg';
import { type Carrier, isCarrier } from './carrier.js';

/** Quanto tempo a escolha feita no "Enviar catálogo" vale até o pagamento cair. */
export const CARRIER_CHOICE_TTL_DAYS = 7;

/**
 * Telefone no formato nacional (DDD + número), para o "5538991886083" do envio
 * e o "+55 (38) 99188-6083" do cadastro virarem a mesma chave.
 */
export function choicePhoneKey(phone: unknown): string | null {
  let digits = String(phone ?? '').replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) digits = digits.slice(2);
  return digits.length >= 10 ? digits : null;
}

export interface CarrierChoices {
  save(phone: string, carrier: Carrier, chosenBy: string | null): Promise<void>;
  /** Escolha ainda valendo para o telefone; null se não houver ou se venceu. */
  find(phone: string): Promise<Carrier | null>;
  clear(phone: string): Promise<void>;
}

export function createPgCarrierChoices(db: Pick<Pool, 'query'>): CarrierChoices {
  return {
    async save(phone, carrier, chosenBy) {
      const key = choicePhoneKey(phone);
      if (!key) return;
      await db.query(
        `insert into hub.carrier_choices (phone, carrier, chosen_by, created_at, expires_at)
         values ($1, $2, $3, now(), now() + ($4::int * interval '1 day'))
         on conflict (phone) do update
           set carrier = excluded.carrier, chosen_by = excluded.chosen_by,
               created_at = excluded.created_at, expires_at = excluded.expires_at`,
        [key, carrier, chosenBy, CARRIER_CHOICE_TTL_DAYS],
      );
    },

    async find(phone) {
      const key = choicePhoneKey(phone);
      if (!key) return null;
      const { rows } = await db.query<{ carrier: string }>(
        'select carrier from hub.carrier_choices where phone = $1 and expires_at > now()',
        [key],
      );
      const carrier = rows[0]?.carrier;
      return isCarrier(carrier) ? carrier : null;
    },

    async clear(phone) {
      const key = choicePhoneKey(phone);
      if (key) await db.query('delete from hub.carrier_choices where phone = $1', [key]);
    },
  };
}
