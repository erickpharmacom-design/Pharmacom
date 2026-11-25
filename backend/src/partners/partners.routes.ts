import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import { PARTNER_FUNCTIONS, type PartnerFunctionName, type PartnersRepository } from './partners.repository.js';

export interface PartnersRoutesOptions {
  repo: PartnersRepository;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
}

// raw: devolve o que o banco retornou (listas e leituras jsonb).
// saved: linha gravada no formato { success, message, payload: [linha] }.
// result: jsonb { success, reason, ... } da função, com payload: [resultado] (o front lê os dois).
type Response = { kind: 'raw' } | { kind: 'saved'; message: string } | { kind: 'result' };

interface RouteSpec {
  fn: PartnerFunctionName;
  write: boolean;
  response: Response;
  /** Muda o desempenho de parceiros da tela Início: limpa o cache dele após sucesso. */
  affectsPerformance?: boolean;
  /** Movimenta estoque: limpa a listagem de produtos (que mostra o saldo) após sucesso. */
  affectsStock?: boolean;
  /** Ajusta nomes de campos que o front envia diferente da assinatura. */
  mapBody?: (body: Record<string, unknown>) => Record<string, unknown>;
}

const RAW: Response = { kind: 'raw' };
const RESULT: Response = { kind: 'result' };
const saved = (message: string): Response => ({ kind: 'saved', message });

const ROUTES: Record<string, RouteSpec> = {
  get_active_athletes: { fn: 'getActiveAthletes', write: false, response: RAW },
  // Ciclo atual da permuta de cada parceiro ativo (combinado, pago) e as vendas que ele trouxe.
  get_partner_cycles: { fn: 'getPartnerCycles', write: false, response: RAW },
  // Permutas como contas a pagar: ciclos com vencimento no período e o que já foi entregue.
  // Ficha do parceiro: histórico mês a mês (permuta, vendas, CMV, clientes novos).
  get_partner_history: { fn: 'getPartnerHistory', write: false, response: RAW },
  get_partner_cycles_by_period: { fn: 'getPartnerCyclesByPeriod', write: false, response: RAW },
  create_athlete: { fn: 'createAthlete', write: true, response: saved('Parceiro cadastrado com sucesso.'), affectsPerformance: true },
  update_athlete: { fn: 'updateAthlete', write: true, response: saved('Parceiro atualizado com sucesso.'), affectsPerformance: true },
  delete_athlete: {
    fn: 'deleteAthlete',
    write: true,
    response: saved('Parceiro removido com sucesso.'),
    affectsPerformance: true,
    // O front envia athlete_id sem o prefixo p_.
    mapBody: (body) => ({ p_athlete_id: body.p_athlete_id ?? body.athlete_id }),
  },
  create_partner_with_products: { fn: 'createPartnerWithProducts', write: true, response: RESULT, affectsPerformance: true, affectsStock: true },
  update_partner_with_products: { fn: 'updatePartnerWithProducts', write: true, response: RESULT, affectsPerformance: true, affectsStock: true },
  get_athlete_leads: { fn: 'getAthleteLeads', write: false, response: RAW },
  create_athlete_lead: { fn: 'createAthleteLead', write: true, response: saved('Lead cadastrado com sucesso.'), affectsPerformance: true },
  update_athlete_lead: { fn: 'updateAthleteLead', write: true, response: saved('Lead atualizado com sucesso.'), affectsPerformance: true },
  delete_athlete_lead: { fn: 'deleteAthleteLead', write: true, response: saved('Lead desativado com sucesso.'), affectsPerformance: true },
  get_partner_financial_summary: { fn: 'getPartnerFinancialSummary', write: false, response: RAW },
  get_partner_payment_accounts: { fn: 'getPartnerPaymentAccounts', write: false, response: RAW },
  get_partner_payment_history: { fn: 'getPartnerPaymentHistory', write: false, response: RAW },
  get_partner_payment_products: { fn: 'getPartnerPaymentProducts', write: false, response: RAW },
  create_partner_cash_payment: { fn: 'createPartnerCashPayment', write: true, response: RESULT },
  create_partner_product_payment: { fn: 'createPartnerProductPayment', write: true, response: RESULT, affectsStock: true },
};

const failed = (result: unknown) => (result as { success?: unknown } | null)?.success === false;

export const partnersRoutes: FastifyPluginAsync<PartnersRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  // preValidation (e não onRequest): o rate-limit roda antes, então token inválido também é contado.
  app.addHook('preValidation', requireSession(sessions));

  for (const [route, spec] of Object.entries(ROUTES)) {
    app.post<{ Body: Record<string, unknown> | undefined }>(
      `/contacts/${route}`,
      {
        config: spec.write ? WRITE_RATE_LIMIT : READ_RATE_LIMIT,
        // A assinatura de cada função filtra os campos no repositório; aqui só exige um objeto.
        schema: { body: { type: 'object' } },
      },
      async (request, reply) => {
        const body = request.body ?? {};
        const args = spec.mapBody ? spec.mapBody(body) : { ...body };
        // Quem registra pagamento/estoque é o usuário da sessão, não o id que o navegador mandou.
        if ('p_user_id' in PARTNER_FUNCTIONS[spec.fn].params) args.p_user_id = request.sessionUserId ?? '';
        let result: unknown;
        try {
          result = await repo.call(spec.fn, args);
        } catch (error) {
          return sendDbError(reply, error);
        }

        if (spec.affectsPerformance && !failed(result)) cache.invalidate('athletes-performance');
        if (spec.affectsStock && !failed(result)) cache.invalidate('products:');

        if (spec.response.kind === 'saved') return { success: true, message: spec.response.message, payload: [result] };
        if (spec.response.kind === 'result') {
          const record = result && typeof result === 'object' ? result : { success: false, reason: 'unexpected_error' };
          return { ...record, payload: [record] };
        }
        return result;
      },
    );
  }
};
