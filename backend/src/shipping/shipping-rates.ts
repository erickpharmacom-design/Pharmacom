import type { Pool, PoolClient } from 'pg';

// Valor do frete cobrado do cliente, por estado e por cidade (tela Envios).
// orders.shipping_rates guarda o valor de cada cidade (o checkout do WhatsApp lê de lá);
// hub.shipping_state_rates guarda o valor do estado, aplicado às cidades sem valor próprio.

export interface StateRate {
  uf: string;
  shippingValue: number | null;
  cities: number;
  customCities: number;
}

export interface CityRate {
  city: string;
  shippingValue: number;
  custom: boolean;
}

export interface ShippingRates {
  listStates(): Promise<StateRate[]>;
  listCities(uf: string): Promise<CityRate[]>;
  /** Novo valor do estado: vale para as cidades sem valor próprio. */
  saveState(uf: string, value: number, updatedBy: string | null): Promise<{ updatedCities: number }>;
  /** Valor próprio da cidade; null volta ao valor do estado. false = cidade não encontrada. */
  saveCity(uf: string, city: string, value: number | null): Promise<boolean>;
  /** Frete de uma cidade (venda manual): o da cidade ou, sem ela na tabela, o do estado. */
  rateFor(uf: string, city: string): Promise<{ shippingValue: number; source: 'city' | 'state' } | null>;
}

const money = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export function createPgShippingRates(pool: Pick<Pool, 'query' | 'connect'>): ShippingRates {
  const inTransaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const result = await work(client);
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };

  return {
    async listStates() {
      const { rows } = await pool.query<{ uf: string; shipping_value: string | null; cities: string; custom_cities: string }>(
        `select coalesce(s.uf, r.uf) as uf, s.shipping_value, coalesce(r.cities, 0) as cities, coalesce(r.custom_cities, 0) as custom_cities
           from hub.shipping_state_rates s
           full join (
             select uf, count(distinct city) as cities, count(distinct city) filter (where custom) as custom_cities
               from orders.shipping_rates group by uf
           ) r on r.uf = s.uf
          order by 1`,
      );
      return rows.map((row) => ({
        uf: row.uf.trim(),
        shippingValue: money(row.shipping_value),
        cities: Number(row.cities),
        customCities: Number(row.custom_cities),
      }));
    },

    async listCities(uf) {
      // A mesma cidade pode ter mais de uma linha (CEPs diferentes): vale o maior valor.
      const { rows } = await pool.query<{ city: string; shipping_value: string; custom: boolean }>(
        `select city, max(shipping_value) as shipping_value, bool_or(custom) as custom
           from orders.shipping_rates where uf = $1
          group by city order by city collate "C"`,
        [uf],
      );
      return rows
        .map((row) => ({ city: row.city, shippingValue: Number(row.shipping_value), custom: row.custom }))
        .sort((a, b) => a.city.localeCompare(b.city, 'pt-BR'));
    },

    async saveState(uf, value, updatedBy) {
      return inTransaction(async (client) => {
        await client.query(
          `insert into hub.shipping_state_rates (uf, shipping_value, updated_by, updated_at)
           values ($1, $2, $3, now())
           on conflict (uf) do update
             set shipping_value = excluded.shipping_value, updated_by = excluded.updated_by, updated_at = now()`,
          [uf, value, updatedBy],
        );
        const { rowCount } = await client.query(
          `update orders.shipping_rates set shipping_value = $2, updated_at = now()
            where uf = $1 and not custom and shipping_value <> $2`,
          [uf, value],
        );
        return { updatedCities: rowCount ?? 0 };
      });
    },

    async saveCity(uf, city, value) {
      return inTransaction(async (client) => {
        let next = value;
        if (next === null) {
          const { rows } = await client.query<{ shipping_value: string }>(
            'select shipping_value from hub.shipping_state_rates where uf = $1',
            [uf],
          );
          if (!rows[0]) throw new Error(`Estado ${uf} sem valor de frete`);
          next = Number(rows[0].shipping_value);
        }
        const { rowCount } = await client.query(
          `update orders.shipping_rates set shipping_value = $3, custom = $4, updated_at = now()
            where uf = $1 and lower(unaccent(trim(city))) = lower(unaccent(trim($2)))`,
          [uf, city, next, value !== null],
        );
        return (rowCount ?? 0) > 0;
      });
    },

    async rateFor(uf, city) {
      const { rows } = await pool.query<{ shipping_value: string; source: 'city' | 'state' }>(
        `select shipping_value, source from (
           select max(shipping_value) as shipping_value, 'city' as source, 1 as priority
             from orders.shipping_rates
            where uf = $1 and lower(unaccent(trim(city))) = lower(unaccent(trim($2)))
           having count(*) > 0
           union all
           select shipping_value, 'state', 2 from hub.shipping_state_rates where uf = $1
         ) rates
         order by priority
         limit 1`,
        [uf, city],
      );
      return rows[0] ? { shippingValue: Number(rows[0].shipping_value), source: rows[0].source } : null;
    },
  };
}
