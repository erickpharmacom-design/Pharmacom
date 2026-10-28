import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import type { CatalogRepository } from './catalog.repository.js';

export interface CatalogRoutesOptions {
  repo: CatalogRepository;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
}

const READ_RATE_LIMIT = { rateLimit: { max: 120, timeWindow: '1 minute' } };
const WRITE_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };
const PRODUCTS_TTL_MS = 60_000;

// Ordem importa (coerceTypes usa a primeira opção que aceitar): null/'' antes de número.
const digits = { type: 'string', pattern: '^\\d{1,18}$' };
const id = { anyOf: [digits, { type: 'integer', minimum: 1 }] };
const optionalId = { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 0 }, digits, { type: 'integer', minimum: 1 }] };
const text = { type: ['string', 'null'], maxLength: 2000 };
const number = { type: ['number', 'null'] };
const boolean = { type: ['boolean', 'null'] };
const integer = { type: ['integer', 'null'] };

const toId = (value: unknown) => (value == null || value === '' ? null : String(value));

export const catalogRoutes: FastifyPluginAsync<CatalogRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  app.addHook('onRequest', requireSession(sessions));

  // Produtos mudaram: a próxima listagem consulta o banco de novo.
  const productsChanged = () => cache.invalidate('products:');

  // ── Produtos ────────────────────────────────────────────────────────────────

  app.post<{
    Body: {
      p_search?: string | null;
      p_group_id?: unknown;
      p_supplier_id?: unknown;
      p_is_active?: boolean | null;
      p_limit?: number;
      p_offset?: number;
    };
  }>(
    '/catalog/list_products',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            p_search: { type: ['string', 'null'], maxLength: 200 },
            p_group_id: optionalId,
            p_supplier_id: optionalId,
            p_is_active: boolean,
            p_limit: { type: 'integer', minimum: 1, maximum: 1000 },
            p_offset: { type: 'integer', minimum: 0 },
          },
        },
      },
    },
    async (request) => {
      const body = request.body ?? {};
      const filter = {
        search: body.p_search?.trim() || null,
        groupId: toId(body.p_group_id),
        supplierId: toId(body.p_supplier_id),
        isActive: body.p_is_active ?? null,
        limit: body.p_limit ?? 100,
        offset: body.p_offset ?? 0,
      };
      return cache.get(`products:${JSON.stringify(filter)}`, PRODUCTS_TTL_MS, () => repo.listProducts(filter));
    },
  );

  app.post<{ Body: { search: string; limit?: number } }>(
    '/catalog/search_products',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['search'],
          properties: {
            search: { type: 'string', minLength: 1, maxLength: 200 },
            limit: { type: 'integer', minimum: 1, maximum: 100 },
          },
        },
      },
    },
    async (request) => repo.searchProducts(request.body.search.trim(), request.body.limit ?? 20),
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/catalog/update_product',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['id'],
          properties: {
            id,
            code: text,
            name: text,
            supplier_id: optionalId,
            group_id: optionalId,
            cost_price: number,
            sale_price: number,
            margin_percent: number,
            description: text,
            brand_id: optionalId,
            barcode: text,
            product_type: text,
            unit_type: text,
            is_service: boolean,
            minimum_stock: number,
            notes: text,
            image_url: text,
            is_active: boolean,
            replenishment_interval_days: integer,
            replenishment_cadence_label: text,
            replenishment_reminder_lead_days: integer,
            replenishment_is_recurring: boolean,
            replenishment_notes: text,
          },
        },
      },
    },
    async (request, reply) => {
      let rows: unknown;
      try {
        rows = await repo.updateProduct(request.body);
      } catch (error) {
        return sendDbError(reply, error);
      }
      if (!Array.isArray(rows) || rows.length === 0) {
        return reply.code(404).send({ success: false, message: 'Produto não encontrado.' });
      }
      productsChanged();
      return { success: true, message: 'Produto atualizado com sucesso.', payload: rows };
    },
  );

  app.post<{ Body: { id: number | string } }>(
    '/catalog/delete_product',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['id'], properties: { id } } },
    },
    async (request, reply) => {
      try {
        const row = await repo.softDeleteProduct(String(request.body.id));
        productsChanged();
        return { success: true, message: 'Produto excluído com sucesso.', payload: [row] };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  app.post<{ Body: { product_id: number | string; minimum_stock: number } }>(
    '/catalog/update_minimum_stock_service_role',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['product_id', 'minimum_stock'],
          properties: { product_id: id, minimum_stock: { type: 'number', minimum: 0 } },
        },
      },
    },
    async (request, reply) => {
      try {
        await repo.updateMinimumStock(String(request.body.product_id), request.body.minimum_stock);
      } catch (error) {
        return sendDbError(reply, error);
      }
      productsChanged();
      return { success: true, message: 'Estoque mínimo atualizado.' };
    },
  );

  app.post<{ Body: Record<string, unknown> }>(
    '/catalog/create-product',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['code', 'name'],
          properties: {
            code: { type: 'string', minLength: 1, maxLength: 200 },
            name: { type: 'string', minLength: 1, maxLength: 500 },
            supplier_id: optionalId,
            group_id: optionalId,
            cost_price: number,
            sale_price: number,
            margin_percent: number,
            description: text,
            brand_id: optionalId,
            barcode: text,
            product_type: text,
            unit_type: text,
            is_service: boolean,
            minimum_stock: number,
            notes: text,
            image_url: text,
            is_active: boolean,
          },
        },
      },
    },
    async (request, reply) => {
      let row: unknown;
      try {
        row = await repo.createProduct(request.body);
      } catch (error) {
        return sendDbError(reply, error);
      }
      productsChanged();
      return { success: true, message: 'Produto criado com sucesso.', payload: [row] };
    },
  );

  // ── Marcas ──────────────────────────────────────────────────────────────────

  // O front usa a mesma rota para criar (sem id) e editar (com id) a marca.
  app.post<{
    Body: { id?: unknown; brand_id?: unknown; p_brand_id?: unknown; name: string; description?: string | null; logo_url?: string | null; is_active?: boolean | null };
  }>(
    '/catalog/create_brand',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          properties: {
            id: optionalId,
            brand_id: optionalId,
            p_brand_id: optionalId,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: text,
            logo_url: text,
            is_active: boolean,
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const brandId = toId(body.id) ?? toId(body.brand_id) ?? toId(body.p_brand_id);
      const input = {
        name: body.name.trim(),
        description: body.description?.trim() || null,
        logoUrl: body.logo_url ?? null,
        isActive: body.is_active ?? true,
      };
      let row: unknown;
      try {
        row = brandId ? await repo.updateBrand(brandId, input) : await repo.createBrand(input);
      } catch (error) {
        return sendDbError(reply, error);
      }
      if (!row) return reply.code(404).send({ success: false, message: 'Marca não encontrada.' });
      return { success: true, message: brandId ? 'Marca atualizada com sucesso.' : 'Marca criada com sucesso.', payload: [row] };
    },
  );


  app.post<{ Body: { p_limit?: number; p_page?: number } }>(
    '/catalog/list_active_brands',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: { p_limit: { type: 'integer', minimum: 1, maximum: 1000 }, p_page: { type: 'integer', minimum: 1 } },
        },
      },
    },
    async (request) => repo.listActiveBrands(request.body?.p_limit ?? 50, request.body?.p_page ?? 1),
  );

  app.post<{ Body: { id: number | string } }>(
    '/catalog/deactivate_brand_service_role',
    {
      config: WRITE_RATE_LIMIT,
      schema: { body: { type: 'object', required: ['id'], properties: { id } } },
    },
    async (request, reply) => {
      try {
        const row = await repo.deactivateBrand(String(request.body.id));
        return { success: true, message: 'Marca removida com sucesso.', payload: [row] };
      } catch (error) {
        return sendDbError(reply, error);
      }
    },
  );

  // ── Grupos ──────────────────────────────────────────────────────────────────

  app.post<{ Body: { client_id?: number | string; limit?: number; page?: number } }>(
    '/catalog/get_product_groups',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            client_id: id,
            limit: { type: 'integer', minimum: 1, maximum: 500 },
            page: { type: 'integer', minimum: 1 },
          },
        },
      },
    },
    async (request) =>
      repo.getProductGroups({
        clientId: String(request.body?.client_id ?? 1),
        limit: request.body?.limit ?? 50,
        page: request.body?.page ?? 1,
      }),
  );

  app.post<{ Body: { name: string; description?: string | null; is_active?: boolean | null } }>(
    '/catalog/create_product_group',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          properties: { name: { type: 'string', maxLength: 200 }, description: text, is_active: boolean },
        },
      },
    },
    async (request, reply) => {
      const result = (await repo.createProductGroup({
        name: request.body.name,
        description: request.body.description ?? null,
        isActive: request.body.is_active ?? true,
      })) as { success?: boolean; message?: string; product_group?: unknown } | null;
      // O front só checa o status HTTP: recusa (ex.: nome repetido) precisa virar 400.
      if (!result || result.success === false) {
        return reply
          .code(400)
          .send({ success: false, message: result?.message || 'Não foi possível criar o grupo de produto.' });
      }
      return { ...result, payload: [result.product_group] };
    },
  );
};
