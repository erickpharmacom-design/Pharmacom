import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import type { CepClient } from '../cep/viacep.client.js';
import { sendDbError as sendGenericDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { id, optionalId, READ_RATE_LIMIT, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { ContactsRepository, DeactivateResult } from './contacts.repository.js';

export interface ContactsRoutesOptions {
  repo: ContactsRepository;
  cep: CepClient;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
}

const CEP_TTL_MS = 24 * 60 * 60 * 1_000;

const field = { type: ['string', 'null'], maxLength: 500 };
const optionalBoolean = { type: ['boolean', 'null'] };

const fieldsSchema = (fields: string[], extra: Record<string, unknown> = {}) => ({
  body: {
    type: 'object',
    properties: {
      ...Object.fromEntries(fields.map((name) => [name, field])),
      contact_type_id: optionalId,
      // null fica null: o banco aplica o padrão (ativo).
      is_active: optionalBoolean,
      ...extra,
    },
  },
});

const CLIENT_TEXT_FIELDS = [
  'full_name', 'cpf', 'birth_date', 'email', 'phone', 'contact_source', 'notes',
  'main_street', 'main_number', 'main_neighborhood', 'main_city', 'main_state', 'main_zip_code', 'main_complement',
  'delivery_street', 'delivery_number', 'delivery_neighborhood', 'delivery_city', 'delivery_state',
  'delivery_zip_code', 'delivery_complement',
];

const SUPPLIER_TEXT_FIELDS = [
  'company_name', 'trade_name', 'document', 'email', 'phone', 'contact_name', 'contact_source', 'notes',
  'street', 'number', 'neighborhood', 'city', 'state', 'zip_code', 'complement',
];

const clientSchema = fieldsSchema(CLIENT_TEXT_FIELDS, { seller_id: optionalId });
const supplierSchema = fieldsSchema(SUPPLIER_TEXT_FIELDS);

const sendDbError = (reply: FastifyReply, error: unknown) =>
  sendGenericDbError(reply, error, { foreignKey: 'Tipo de contato ou vendedor inválido.' });

const saved = (message: string, row: unknown) => ({ success: true, message, payload: [row] });

const sendDeactivate = (reply: FastifyReply, result: DeactivateResult | null, notFound: string) => {
  // A função devolve success=false quando o id não existe (mensagem em inglês): responde em português.
  if (!result?.success) return reply.code(404).send({ success: false, message: notFound });
  return { success: true, message: result.message, payload: [result] };
};

export const contactsRoutes: FastifyPluginAsync<ContactsRoutesOptions> = async (
  app,
  { repo, cep, clientId, sessions, cache },
) => {
  // O front manda alguns POSTs com Content-Type JSON e corpo vazio (ex.: get_suppliers).
  // Corpo vazio vira {}; o resto usa o parser padrão do Fastify (com proteção contra __proto__).
  const defaultJsonParser = app.getDefaultJsonParser('error', 'error');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (!String(body).trim()) return done(null, {});
    defaultJsonParser(request, body as string, done);
  });

  app.addHook('onRequest', requireClientId(clientId));
  // preValidation (e não onRequest): o rate-limit roda antes, então token inválido também é contado.
  app.addHook('preValidation', requireSession(sessions));

  // ── Clientes ────────────────────────────────────────────────────────────────

  app.post<{ Body: { client_id?: number | string | null; page?: number; per_page?: number } }>(
    '/clients/get_clients',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            client_id: optionalId,
            page: { type: 'integer', minimum: 1 },
            per_page: { type: 'integer', minimum: 1, maximum: 100 },
          },
        },
      },
    },
    async (request) => {
      const { client_id, page, per_page } = request.body ?? {};
      return repo.getClients({
        page: page ?? 1,
        limit: per_page ?? 20,
        clientId: client_id == null || client_id === '' ? null : String(client_id),
      });
    },
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/clients/create_client',
    { config: WRITE_RATE_LIMIT, schema: clientSchema },
    async (request, reply) => {
      try {
        return saved('Cliente cadastrado com sucesso.', await repo.createClient(request.body ?? {}));
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/clients/create_or_update_client',
    { config: WRITE_RATE_LIMIT, schema: clientSchema },
    async (request, reply) => {
      try {
        return saved('Cliente salvo com sucesso.', await repo.createOrUpdateClient(request.body ?? {}));
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { client_id: number | string } }>(
    '/clients/deactivate_client',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['client_id'], properties: { client_id: id } } },
    },
    async (request, reply) =>
      sendDeactivate(reply, await repo.deactivateClient(String(request.body.client_id)), 'Cliente não encontrado.'),
  );

  app.post<{ Body: { cep?: string; zip_code?: string } }>(
    '/clients/get-address-by-cep',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: { cep: { type: 'string', maxLength: 20 }, zip_code: { type: 'string', maxLength: 20 } },
        },
      },
    },
    async (request, reply) => {
      const digits = String(request.body?.cep ?? request.body?.zip_code ?? '').replace(/\D/g, '');
      if (digits.length !== 8) {
        return reply.code(400).send({ success: false, message: 'CEP inválido. Informe 8 dígitos.' });
      }
      let address;
      try {
        address = await cache.get(`cep:${digits}`, CEP_TTL_MS, () => cep.lookup(digits));
      } catch (error) {
        request.log.warn({ err: error }, 'falha ao consultar CEP');
        return reply
          .code(502)
          .send({ success: false, message: 'Não foi possível consultar o CEP agora. Tente novamente.' });
      }
      if (!address) return reply.code(404).send({ success: false, message: 'CEP não encontrado.' });
      return { success: true, return: address };
    },
  );

  // ── Fornecedores ────────────────────────────────────────────────────────────

  app.post('/suppliers/get_suppliers', { config: READ_RATE_LIMIT }, async () => repo.getSuppliers());

  app.post<{ Body: Record<string, unknown> }>(
    '/suppliers/create_supplier',
    { config: WRITE_RATE_LIMIT, schema: supplierSchema },
    async (request, reply) => {
      try {
        return saved('Fornecedor cadastrado com sucesso.', await repo.createSupplier(request.body ?? {}));
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/suppliers/create_or_update_supplier',
    { config: WRITE_RATE_LIMIT, schema: supplierSchema },
    async (request, reply) => {
      try {
        return saved('Fornecedor salvo com sucesso.', await repo.createOrUpdateSupplier(request.body ?? {}));
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { supplier_id: number | string } }>(
    '/suppliers/deactivate_supplier',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['supplier_id'], properties: { supplier_id: id } } },
    },
    async (request, reply) =>
      sendDeactivate(
        reply,
        await repo.deactivateSupplier(String(request.body.supplier_id)),
        'Fornecedor não encontrado.',
      ),
  );

  // ── Vendedores ──────────────────────────────────────────────────────────────

  app.post<{
    Body: {
      p_id?: number | string | null;
      p_name?: string | null;
      p_email?: string | null;
      p_phone?: string | null;
      p_is_active?: boolean | null;
      p_limit?: number;
      p_offset?: number;
    };
  }>(
    '/sellers/get_sellers',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            p_id: optionalId,
            p_name: field,
            p_email: field,
            p_phone: field,
            p_is_active: { type: ['boolean', 'null'] },
            p_limit: { type: 'integer', minimum: 1, maximum: 500 },
            p_offset: { type: 'integer', minimum: 0 },
          },
        },
      },
    },
    async (request) => {
      const body = request.body ?? {};
      return repo.getSellers({
        id: body.p_id == null || body.p_id === '' ? null : String(body.p_id),
        name: body.p_name ?? null,
        email: body.p_email ?? null,
        phone: body.p_phone ?? null,
        isActive: body.p_is_active ?? null,
        limit: body.p_limit ?? 50,
        offset: body.p_offset ?? 0,
      });
    },
  );

  app.post<{ Body: { search?: string } | undefined }>(
    '/clients/get-all-clients',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { search: { type: 'string', maxLength: 200 } } } },
    },
    async (request) => repo.searchClientsWithAddress(request.body?.search?.trim() || null),
  );

  // Aniversariantes do mês (padrão: o mês atual em Brasília).
  app.post<{ Body: { month?: number } | undefined }>(
    '/clients/get_birthdays',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { month: { type: 'integer', minimum: 1, maximum: 12 } } } },
    },
    async (request) => {
      const month =
        request.body?.month ??
        Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', month: 'numeric' }).format(new Date()));
      return { month, clients: await repo.birthdaysInMonth(month) };
    },
  );
};
