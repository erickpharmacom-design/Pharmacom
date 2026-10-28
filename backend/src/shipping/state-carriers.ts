import type { Pool } from 'pg';
import { type Carrier, defaultCarrier, isCarrier, normalizeState } from './carrier.js';

export const BRAZIL_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

export interface StateCarrier {
  state: string;
  carrier: Carrier;
}

export interface StateCarriers {
  /** Os 27 estados: o configurado na tela Envios ou, sem linha, a regra padrão. */
  list(): Promise<StateCarrier[]>;
  save(items: StateCarrier[], updatedBy: string | null): Promise<void>;
  /** Transportadora do estado de entrega; se o banco falhar, vale a regra padrão. */
  carrierFor(state: string): Promise<Carrier>;
}

const CACHE_MS = 60_000;

export function createPgStateCarriers(db: Pick<Pool, 'query'>, now: () => number = Date.now): StateCarriers {
  let cached: { map: Map<string, Carrier>; until: number } | null = null;

  const load = async () => {
    if (cached && cached.until > now()) return cached.map;
    const { rows } = await db.query<{ state: string; carrier: string }>('select state, carrier from hub.state_carriers');
    const map = new Map<string, Carrier>();
    for (const row of rows) if (isCarrier(row.carrier)) map.set(row.state.trim(), row.carrier);
    cached = { map, until: now() + CACHE_MS };
    return map;
  };

  return {
    async list() {
      const map = await load();
      return BRAZIL_STATES.map((state) => ({ state, carrier: map.get(state) ?? defaultCarrier(state) }));
    },

    async save(items, updatedBy) {
      if (items.length === 0) return;
      await db.query(
        `insert into hub.state_carriers (state, carrier, updated_by, updated_at)
         select x.state, x.carrier, $3, now()
           from unnest($1::text[], $2::text[]) as x(state, carrier)
         on conflict (state) do update
           set carrier = excluded.carrier, updated_by = excluded.updated_by, updated_at = now()`,
        [items.map((item) => item.state), items.map((item) => item.carrier), updatedBy],
      );
      cached = null;
    },

    async carrierFor(state) {
      const uf = normalizeState(state);
      try {
        return (await load()).get(uf) ?? defaultCarrier(uf);
      } catch {
        return defaultCarrier(uf);
      }
    },
  };
}
