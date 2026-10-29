import type { Pool } from 'pg';

type Fields = Record<string, unknown>;

export interface SellersFilter {
  id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean | null;
  limit: number;
  offset: number;
}

export interface DeactivateResult {
  success: boolean;
  message: string;
}

export interface ContactsRepository {
  getClients(input: { page: number; limit: number; clientId: string | null }): Promise<unknown>;
  createClient(fields: Fields): Promise<unknown>;
  createOrUpdateClient(fields: Fields): Promise<unknown>;
  deactivateClient(clientId: string): Promise<DeactivateResult | null>;
  getSuppliers(): Promise<unknown>;
  createSupplier(fields: Fields): Promise<unknown>;
  createOrUpdateSupplier(fields: Fields): Promise<unknown>;
  deactivateSupplier(supplierId: string): Promise<DeactivateResult | null>;
  getSellers(filter: SellersFilter): Promise<unknown>;
  searchClientsWithAddress(search: string | null): Promise<unknown>;
  birthdaysInMonth(month: number): Promise<Birthday[]>;
}

export interface Birthday {
  client_id: string;
  full_name: string;
  phone: string | null;
  /** Dia do aniversário no mês. */
  day: number;
  /** Idade que completa neste ano (null se o ano de nascimento for inválido). */
  age: number | null;
}

// Campos na ordem dos parâmetros das funções existentes; o tipo define o cast SQL.
type FieldType = 'text' | 'bigint' | 'date' | 'boolean';

export const CLIENT_FIELDS: Array<[string, FieldType]> = [
  ['contact_type_id', 'bigint'],
  ['seller_id', 'bigint'],
  ['full_name', 'text'],
  ['cpf', 'text'],
  ['birth_date', 'date'],
  ['email', 'text'],
  ['phone', 'text'],
  ['contact_source', 'text'],
  ['notes', 'text'],
  ['main_street', 'text'],
  ['main_number', 'text'],
  ['main_neighborhood', 'text'],
  ['main_city', 'text'],
  ['main_state', 'text'],
  ['main_zip_code', 'text'],
  ['main_complement', 'text'],
  ['delivery_street', 'text'],
  ['delivery_number', 'text'],
  ['delivery_neighborhood', 'text'],
  ['delivery_city', 'text'],
  ['delivery_state', 'text'],
  ['delivery_zip_code', 'text'],
  ['delivery_complement', 'text'],
];

export const SUPPLIER_FIELDS: Array<[string, FieldType]> = [
  ['contact_type_id', 'bigint'],
  ['company_name', 'text'],
  ['trade_name', 'text'],
  ['document', 'text'],
  ['email', 'text'],
  ['phone', 'text'],
  ['contact_name', 'text'],
  ['contact_source', 'text'],
  ['notes', 'text'],
  ['street', 'text'],
  ['number', 'text'],
  ['neighborhood', 'text'],
  ['city', 'text'],
  ['state', 'text'],
  ['zip_code', 'text'],
  ['complement', 'text'],
];

const IS_ACTIVE: [string, FieldType] = ['is_active', 'boolean'];

const cast = (type: FieldType) => (type === 'text' ? '' : `::${type}`);

// '' em id/data/booleano não converte no Postgres: vira null, como um campo não informado.
const toParam = (value: unknown, type: FieldType) => {
  if (value === undefined) return null;
  if (type !== 'text' && value === '') return null;
  return value;
};

// Chamada por parâmetros nomeados (p_x => $n): não depende da ordem na assinatura.
const namedCall = (fn: string, spec: Array<[string, FieldType]>, fields: Fields) => ({
  sql: `select to_jsonb(r) as result from ${fn}(${spec
    .map(([name, type], index) => `p_${name} => $${index + 1}${cast(type)}`)
    .join(', ')}) r`,
  params: spec.map(([name, type]) => toParam(fields[name], type)),
});

const LIST = (call: string) => `select coalesce(jsonb_agg(t), '[]'::jsonb) as result from ${call} t`;

// Só chama funções existentes no schema contacts.
export function createPgContactsRepository(db: Pick<Pool, 'query'>): ContactsRepository {
  const result = async (sql: string, params: unknown[]) => {
    const { rows } = await db.query(sql, params);
    return rows[0]?.result ?? null;
  };
  const list = async (sql: string, params: unknown[]) => (await result(sql, params)) ?? [];
  const call = (fn: string, spec: Array<[string, FieldType]>, fields: Fields) => {
    const { sql, params } = namedCall(fn, spec, fields);
    return result(sql, params);
  };
  // ids chegam como texto e o Postgres converte (::bigint): sem perda de precisão em ids grandes.
  const deactivate = async (fn: string, id: string): Promise<DeactivateResult | null> => {
    const { rows } = await db.query(`select success, message from ${fn}($1::bigint)`, [id]);
    return rows[0] ? { success: rows[0].success === true, message: rows[0].message ?? '' } : null;
  };

  return {
    getClients: ({ page, limit, clientId }) =>
      list(LIST('contacts.get_clients(p_page => $1, p_limit => $2, p_client_id => $3::bigint)'), [
        page,
        limit,
        clientId,
      ]),

    createClient: (fields) => call('contacts.create_client', [...CLIENT_FIELDS, IS_ACTIVE], fields),
    // create_or_update_* checam `auth.role() <> 'service_role'`. Na conexão direta (sem claims JWT)
    // auth.role() é NULL e a checagem não dispara — mesmo efeito da chamada service_role da Hyperflow.
    // Se algum dia a conexão definir request.jwt.claims, essas rotas passam a responder 400.
    createOrUpdateClient: (fields) => call('contacts.create_or_update_client', CLIENT_FIELDS, fields),
    deactivateClient: (clientId) => deactivate('contacts.deactivate_client', clientId),

    // O padrão da função é 50; o front não pagina fornecedores, então pede uma página grande.
    getSuppliers: () => list(LIST('contacts.get_suppliers(p_limit => 1000)'), []),
    createSupplier: (fields) => call('contacts.create_supplier', [...SUPPLIER_FIELDS, IS_ACTIVE], fields),
    createOrUpdateSupplier: (fields) => call('contacts.create_or_update_supplier', SUPPLIER_FIELDS, fields),
    deactivateSupplier: (supplierId) => deactivate('contacts.deactivate_supplier', supplierId),

    getSellers: ({ id, name, email, phone, isActive, limit, offset }) =>
      list(
        LIST(
          'contacts.get_sellers(p_id => $1::bigint, p_name => $2, p_email => $3, p_phone => $4, p_is_active => $5::boolean, p_limit => $6, p_offset => $7)',
        ),
        [id, name, email, phone, isActive, limit, offset],
      ),

    // Busca de clientes da tela de envio de catálogo / venda manual (endereço de entrega ou principal).
    searchClientsWithAddress: (search) =>
      list(LIST('contacts.search_clients_with_address(p_search => $1)'), [search]),

    // Aniversariantes de um mês (clientes ativos com data de nascimento), pelo dia.
    birthdaysInMonth: async (month) => {
      const { rows } = await db.query<{ client_id: string; full_name: string; phone: string | null; day: number; age: number | null }>(
        `select id::text as client_id, full_name, phone,
                extract(day from birth_date)::int as day,
                case when birth_date > date '1900-01-01'
                     then (extract(year from now() at time zone 'America/Sao_Paulo') - extract(year from birth_date))::int
                end as age
           from contacts.clients
          where is_active and birth_date is not null and extract(month from birth_date) = $1
          order by extract(day from birth_date), full_name`,
        [month],
      );
      return rows;
    },
  };
}
