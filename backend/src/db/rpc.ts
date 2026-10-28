import type { Pool } from 'pg';

type Db = Pick<Pool, 'query'>;

/** Valor + cast SQL opcional (ex.: jsonb). Sem cast, o Postgres converte para o tipo do parâmetro. */
export type RpcArg = unknown | { value: unknown; cast: 'jsonb' | 'json' };

const FUNCTION_NAME = /^[a-z_][a-z0-9_]*\.[a-z0-9_]+$/;
const PARAM_NAME = /^[a-z_][a-z0-9_]*$/;

interface FunctionShape {
  /** setof / returns table: lista de linhas. */
  returnsSet: boolean;
  /** Tipo composto (uma linha com colunas). */
  composite: boolean;
}

const isCast = (arg: unknown): arg is { value: unknown; cast: 'jsonb' | 'json' } =>
  typeof arg === 'object' && arg !== null && 'cast' in arg && 'value' in arg;

/**
 * Chama uma função do banco com parâmetros nomeados e devolve o resultado no mesmo
 * formato que a API REST do Supabase (PostgREST) devolvia para a Hyperflow:
 * função de lista → array de linhas; função de valor (json, número...) → o valor.
 */
export function createRpc(db: Db) {
  const shapes = new Map<string, Promise<FunctionShape>>();

  const shapeOf = (fn: string) => {
    let shape = shapes.get(fn);
    if (!shape) {
      const [schema, name] = fn.split('.');
      shape = db
        .query(
          `select p.proretset as returns_set, t.typtype = 'c' as composite
             from pg_proc p
             join pg_namespace n on n.oid = p.pronamespace
             join pg_type t on t.oid = p.prorettype
            where n.nspname = $1 and p.proname = $2
            limit 1`,
          [schema, name],
        )
        .then(({ rows }) => {
          if (!rows[0]) throw new Error(`Função ${fn} não existe no banco`);
          return { returnsSet: rows[0].returns_set === true, composite: rows[0].composite === true };
        });
      // Erro não fica guardado: a próxima chamada consulta de novo.
      shape.catch(() => shapes.delete(fn));
      shapes.set(fn, shape);
    }
    return shape;
  };

  return async function rpc(fn: string, args: Record<string, RpcArg> = {}): Promise<unknown> {
    if (!FUNCTION_NAME.test(fn)) throw new Error(`Nome de função inválido: ${fn}`);
    const entries = Object.entries(args).filter(([, value]) => value !== undefined);
    for (const [name] of entries) {
      if (!PARAM_NAME.test(name)) throw new Error(`Nome de parâmetro inválido: ${name}`);
    }
    const call = `${fn}(${entries
      .map(([name, arg], index) => `${name} => $${index + 1}${isCast(arg) ? `::${arg.cast}` : ''}`)
      .join(', ')})`;
    const params = entries.map(([, arg]) => {
      const value = isCast(arg) ? arg.value : arg;
      return isCast(arg) ? JSON.stringify(value) : value;
    });

    const shape = await shapeOf(fn);
    if (shape.returnsSet) {
      const { rows } = await db.query(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as result from ${call} t`, params);
      return rows[0]?.result ?? [];
    }
    if (shape.composite) {
      const { rows } = await db.query(`select to_jsonb(t) as result from ${call} t`, params);
      return rows[0]?.result ?? null;
    }
    // to_jsonb: numeric/bigint chegam como número, igual à API REST.
    const { rows } = await db.query(`select to_jsonb(${call}) as result`, params);
    return rows[0]?.result ?? null;
  };
}

export type Rpc = ReturnType<typeof createRpc>;
