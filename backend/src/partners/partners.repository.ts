import type { Pool } from 'pg';

type ParamType = 'text' | 'jsonb' | 'numeric' | 'date';
type ResultKind = 'list' | 'row' | 'json';

interface FunctionSpec {
  fn: string;
  params: Record<string, ParamType>;
  kind: ResultKind;
}

const text = (...names: string[]): Record<string, ParamType> =>
  Object.fromEntries(names.map((name) => [name, 'text' as const]));

// Funções existentes no Supabase (as mesmas que a Hyperflow chamava) e a assinatura de cada uma.
// Só os parâmetros listados chegam ao banco.
export const PARTNER_FUNCTIONS = {
  getActiveAthletes: { fn: 'contacts.get_active_athletes', params: {}, kind: 'list' },
  getPartnerCycles: { fn: 'contacts.get_partner_cycles', params: {}, kind: 'list' },
  getPartnerHistory: { fn: 'contacts.get_partner_history', params: text('p_partner_id'), kind: 'list' },
  getPartnerCyclesByPeriod: { fn: 'contacts.get_partner_cycles_by_period', params: { p_start: 'date', p_end: 'date' }, kind: 'list' },
  createAthlete: {
    fn: 'contacts.create_athlete',
    params: text('p_name', 'p_product_brands', 'p_barter_total_cost', 'p_sponsorship_expiration_date', 'p_is_active', 'p_profile_type'),
    kind: 'row',
  },
  updateAthlete: {
    fn: 'contacts.update_athlete',
    params: text('p_athlete_id', 'p_name', 'p_product_brands', 'p_barter_total_cost', 'p_sponsorship_expiration_date', 'p_is_active'),
    kind: 'row',
  },
  deleteAthlete: { fn: 'contacts.delete_athlete', params: text('p_athlete_id'), kind: 'row' },
  createPartnerWithProducts: {
    fn: 'contacts.create_partner_with_products_1',
    params: {
      p_name: 'text',
      p_profile_type: 'text',
      p_product_brands: 'jsonb',
      p_barter_total_cost: 'numeric',
      p_product_received_date: 'date',
      p_sponsorship_expiration_date: 'date',
      p_items: 'jsonb',
      p_user_id: 'text',
    },
    kind: 'json',
  },
  updatePartnerWithProducts: {
    fn: 'contacts.update_partner_with_products_1',
    params: {
      p_partner_id: 'text',
      p_name: 'text',
      p_product_brands: 'jsonb',
      p_barter_total_cost: 'numeric',
      p_product_received_date: 'date',
      p_sponsorship_expiration_date: 'date',
      p_new_items: 'jsonb',
      p_user_id: 'text',
    },
    kind: 'json',
  },
  getAthleteLeads: { fn: 'contacts.get_active_athlete_leads', params: {}, kind: 'list' },
  createAthleteLead: { fn: 'contacts.create_athlete_lead', params: text('p_athlete_id', 'p_phone'), kind: 'row' },
  updateAthleteLead: {
    fn: 'contacts.update_athlete_lead',
    params: text('p_lead_id', 'p_athlete_id', 'p_phone', 'p_is_active'),
    kind: 'row',
  },
  deleteAthleteLead: { fn: 'contacts.delete_athlete_lead', params: text('p_lead_id'), kind: 'row' },
  getPartnerFinancialSummary: { fn: 'contacts.get_partner_financial_summary', params: text('p_partner_id'), kind: 'json' },
  getPartnerPaymentAccounts: { fn: 'contacts.get_partner_payment_accounts', params: {}, kind: 'list' },
  getPartnerPaymentHistory: {
    fn: 'contacts.get_partner_payment_history',
    params: text('p_partner_id', 'p_agreement_id'),
    kind: 'json',
  },
  getPartnerPaymentProducts: { fn: 'contacts.get_partner_payment_products', params: {}, kind: 'list' },
  createPartnerCashPayment: {
    fn: 'contacts.create_partner_cash_payment',
    params: text('p_agreement_id', 'p_partner_id', 'p_account_id', 'p_amount', 'p_notes', 'p_user_id'),
    kind: 'json',
  },
  createPartnerProductPayment: {
    fn: 'contacts.create_partner_product_payment',
    params: text('p_agreement_id', 'p_partner_id', 'p_items', 'p_notes', 'p_user_id'),
    kind: 'json',
  },
} satisfies Record<string, FunctionSpec>;

export type PartnerFunctionName = keyof typeof PARTNER_FUNCTIONS;

export interface PartnersRepository {
  call(name: PartnerFunctionName, args: Record<string, unknown>): Promise<unknown>;
}

// Mesma conversão que a API REST do Supabase fazia ao receber JSON para parâmetros text:
// listas/objetos viram JSON, números/booleanos viram texto.
const toParam = (value: unknown, type: ParamType): unknown => {
  if (value === null) return null;
  if ((type === 'numeric' || type === 'date') && value === '') return null;
  if (type === 'numeric' || type === 'date') return value;
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

const cast = (type: ParamType) => (type === 'text' ? '' : `::${type}`);

export function createPgPartnersRepository(db: Pick<Pool, 'query'>): PartnersRepository {
  return {
    async call(name, args) {
      const spec: FunctionSpec = PARTNER_FUNCTIONS[name];
      // Só os campos enviados: os ausentes ficam com o padrão da função.
      const provided = Object.entries(spec.params).filter(([param]) => args[param] !== undefined);
      const call = `${spec.fn}(${provided.map(([param, type], i) => `${param} => $${i + 1}${cast(type)}`).join(', ')})`;
      const params = provided.map(([param, type]) => toParam(args[param], type));

      const sql =
        spec.kind === 'list'
          ? `select coalesce(jsonb_agg(t), '[]'::jsonb) as result from ${call} t`
          : spec.kind === 'row'
            ? `select to_jsonb(t) as result from ${call} t`
            : `select ${call} as result`;

      const { rows } = await db.query(sql, params);
      const result = rows[0]?.result ?? null;
      return spec.kind === 'list' ? (result ?? []) : result;
    },
  };
}
