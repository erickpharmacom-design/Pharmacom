import type { FastifyPluginAsync } from 'fastify';
import type { SessionValidator } from '../auth/session-validator.js';
import type { TtlCache } from '../cache/ttl-cache.js';
import { safeDbMessage, sendDbError } from '../http/db-errors.js';
import { requireClientId, requireSession } from '../http/guards.js';
import { id, optionalId, READ_RATE_LIMIT, toId, WRITE_RATE_LIMIT } from '../http/route-schemas.js';
import type { CatalogRepository } from './catalog.repository.js';
import { saleTermsSchema, toSaleTerms, type SaleTermsBody, type SaleTermsService } from '../finance/sales.js';

export interface CatalogRoutesOptions {
  repo: CatalogRepository;
  clientId: string;
  sessions: SessionValidator;
  cache: TtlCache;
  /** Forma de pagamento da venda manual (Pix, cartão, fiado). */
  saleTerms?: SaleTermsService;
}

const PRODUCTS_TTL_MS = 60_000;

const text = { type: ['string', 'null'], maxLength: 2000 };
// Descrição e notas do produto: há descrições cadastradas com mais de 3 mil caracteres.
const LONG_TEXT_MAX = 10_000;
const longText = { type: ['string', 'null'], maxLength: LONG_TEXT_MAX };
// 3 campos longos de até 4 bytes por caractere cabem com folga (o padrão do app é 10 KB).
const PRODUCT_BODY_LIMIT = 192 * 1024;
const number = { type: ['number', 'null'] };
const boolean = { type: ['boolean', 'null'] };
const integer = { type: ['integer', 'null'] };
// Campos de orders.register_manual_sale que o fluxo da Hyperflow repassava (fora products).
const MANUAL_SALE_FIELDS = [
  'header_client_id',
  'client_id',
  'user_id',
  'user_phone',
  'catalog_id',
  'include_insurance',
  'insurance_base_value',
  'insurance_value',
  'insurance_rate',
  'include_discount',
  'discount_type',
  'discount_value',
  'idempotency_key',
];
// A função converte e valida cada campo (texto vazio = ausente).
const scalar = { type: ['string', 'number', 'boolean', 'null'], maxLength: 200 };

// Campos do formulário de produto (parâmetros de update_product1), usados no cadastro e na edição.
const PRODUCT_FIELDS = {
  code: text,
  name: text,
  supplier_id: optionalId,
  group_id: optionalId,
  cost_price: number,
  sale_price: number,
  margin_percent: number,
  description: longText,
  brand_id: optionalId,
  barcode: text,
  product_type: text,
  unit_type: text,
  is_service: boolean,
  minimum_stock: number,
  notes: longText,
  image_url: text,
  is_active: boolean,
  replenishment_interval_days: integer,
  replenishment_cadence_label: text,
  replenishment_reminder_lead_days: integer,
  replenishment_is_recurring: boolean,
  replenishment_notes: longText,
};

export const catalogRoutes: FastifyPluginAsync<CatalogRoutesOptions> = async (
  app,
  { repo, clientId, sessions, cache, saleTerms },
) => {
  app.addHook('onRequest', requireClientId(clientId));
  // preValidation (e não onRequest): o rate-limit roda antes, então token inválido também é contado.
  app.addHook('preValidation', requireSession(sessions));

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
      bodyLimit: PRODUCT_BODY_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['id'],
          properties: { id, ...PRODUCT_FIELDS },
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

  // Só produtos ativos, publicados no catálogo da Meta e com saldo em estoque.
  app.post<{ Body: { search?: string } | undefined }>(
    '/catalog/get-meta-products',
    {
      config: READ_RATE_LIMIT,
      schema: { body: { type: 'object', properties: { search: { type: 'string', maxLength: 200 } } } },
    },
    async (request) => repo.getMetaProducts(request.body?.search?.trim() || null),
  );

  // ── Marcas ──────────────────────────────────────────────────────────────────

  // Criar e editar marca na mesma rota (o front manda id ao editar). Com id, atualiza a marca
  // existente em vez de criar uma duplicada (era o que o fluxo da Hyperflow fazia).
  app.post<{
    Body: { name: string; description?: string | null; logo_url?: string | null; is_active?: boolean | null; id?: unknown; brand_id?: unknown; p_brand_id?: unknown };
  }>(
    '/catalog/create_brand',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          properties: {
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
      const rawId = body.id ?? body.brand_id ?? body.p_brand_id;
      const brandId = rawId == null || rawId === '' ? null : String(rawId);
      if (brandId !== null && !/^\d{1,18}$/.test(brandId)) {
        return reply.code(400).send({ success: false, message: 'Marca inválida.' });
      }
      const name = body.name.trim();
      if (!name) {
        return reply.code(400).send({ success: false, message: 'Informe o nome da marca.' });
      }
      const input = {
        name,
        description: body.description?.trim() || null,
        logoUrl: body.logo_url || null,
        isActive: body.is_active ?? true,
      };
      let row: unknown;
      try {
        row = brandId ? await repo.updateBrand(brandId, input) : await repo.createBrand(input);
      } catch (error) {
        return sendDbError(reply, error);
      }
      if (brandId && !row) {
        return reply.code(404).send({ success: false, message: 'Marca não encontrada.' });
      }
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

  // ── Cadastro de produto e venda manual (mesmos passos dos fluxos da Hyperflow) ──

  // Grava o formulário inteiro (o fluxo da Hyperflow salvava só 6 campos e calculava o preço de venda).
  app.post<{
    Body: Record<string, unknown> & {
      code: string;
      name: string;
      supplier_id: number | string;
      group_id: number | string;
      cost_price: number;
      margin_percent: number;
    };
  }>(
    '/catalog/create-product',
    {
      config: WRITE_RATE_LIMIT,
      bodyLimit: PRODUCT_BODY_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['code', 'name', 'supplier_id', 'group_id', 'cost_price', 'margin_percent'],
          properties: {
            ...PRODUCT_FIELDS,
            code: { type: 'string', minLength: 1, maxLength: 200 },
            name: { type: 'string', minLength: 1, maxLength: 500 },
            supplier_id: id,
            group_id: id,
            cost_price: { type: 'number', minimum: 0 },
            margin_percent: { type: 'number' },
          },
        },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const fields: Record<string, unknown> = Object.fromEntries(
        Object.keys(PRODUCT_FIELDS).filter((name) => body[name] !== undefined).map((name) => [name, body[name]]),
      );
      let row: unknown;
      try {
        row = await repo.createProduct({
          ...fields,
          name: body.name.trim(),
          code: body.code.trim(),
          supplier_id: String(body.supplier_id),
          group_id: String(body.group_id),
          cost_price: body.cost_price,
          margin_percent: body.margin_percent,
        });
      } catch (error) {
        return sendDbError(reply, error, { foreignKey: 'Fornecedor ou grupo não encontrado.' });
      }
      productsChanged();
      return { success: true, message: 'Produtos criados com sucesso', payload: [row] };
    },
  );

  app.post<{
    Body: { payload: Record<string, unknown> & { products: Array<{ id: unknown; quantity: unknown }>; payment_terms?: SaleTermsBody } };
  }>(
    '/orders/register_manual_sale',
    {
      config: WRITE_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          required: ['payload'],
          properties: {
            payload: {
              type: 'object',
              required: ['products'],
              properties: {
                ...Object.fromEntries(MANUAL_SALE_FIELDS.map((name) => [name, scalar])),
                products: {
                  type: 'array',
                  maxItems: 200,
                  items: {
                    type: 'object',
                    required: ['id', 'quantity'],
                    properties: { id: scalar, quantity: scalar },
                  },
                },
                payment_terms: saleTermsSchema,
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const input = request.body.payload;
      // Só os campos que o fluxo da Hyperflow repassava. Diferença proposital: ele mandava só
      // products[0]; aqui vão todos os produtos (a função percorre a lista inteira).
      const payload: Record<string, unknown> = Object.fromEntries(
        MANUAL_SALE_FIELDS.filter((name) => input[name] !== undefined).map((name) => [name, input[name]]),
      );
      payload.products = input.products.map((product) => ({ id: product.id, quantity: product.quantity }));

      const terms = toSaleTerms(input.payment_terms);
      let result: { sale_order_id?: unknown; payment_id?: unknown; message?: unknown; code?: unknown } | null;
      try {
        if (terms) {
          if (!saleTerms) return reply.code(503).send({ success: false, message: 'Forma de pagamento indisponível.' });
          const problem = await saleTerms.problem(terms, false);
          if (problem) return reply.code(400).send({ success: false, message: problem });
          // Venda e forma de pagamento na mesma transação.
          result = (await repo.registerManualSale(payload, async (db, created) => {
            const sale = created as typeof result;
            if (sale?.sale_order_id == null || sale.payment_id == null) return; // recusa da função: segue para a mensagem
            await saleTerms.apply(db, {
              saleOrderId: String(sale.sale_order_id),
              paymentId: String(sale.payment_id),
              terms,
              userId: request.sessionUserId!,
            });
          })) as typeof result;
        } else {
          result = (await repo.registerManualSale(payload)) as typeof result;
        }
      } catch (error) {
        return sendDbError(reply, error);
      }
      // A função não lança: em erro devolve { message, code } (a Hyperflow tratava isso como sucesso).
      if (!result || result.sale_order_id == null) {
        const message = typeof result?.message === 'string' && result.message ? safeDbMessage(result.message) : 'Falha ao criar';
        return reply.code(400).send({ success: false, message, code: result?.code ?? null });
      }
      // Venda nova baixa estoque e entra nos números da tela Início.
      for (const prefix of ['products:', 'sales:', 'orders-sellers:', 'sellers:', 'scoreboard:', 'crm:']) {
        cache.invalidate(prefix);
      }
      return { success: true, message: 'Venda criada com sucesso', payload: [result] };
    },
  );

  // ── Grupos ──────────────────────────────────────────────────────────────────

  // O front ainda manda client_id: 1, mas a função ignora esse parâmetro (base de um cliente só).
  app.post<{ Body: { limit?: number; page?: number } }>(
    '/catalog/get_product_groups',
    {
      config: READ_RATE_LIMIT,
      schema: {
        body: {
          type: 'object',
          properties: {
            limit: { type: 'integer', minimum: 1, maximum: 500 },
            page: { type: 'integer', minimum: 1 },
          },
        },
      },
    },
    async (request) => repo.getProductGroups({ limit: request.body?.limit ?? 50, page: request.body?.page ?? 1 }),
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
      let result: { success?: boolean; message?: string; product_group?: unknown } | null;
      try {
        result = (await repo.createProductGroup({
          name: request.body.name,
          description: request.body.description ?? null,
          isActive: request.body.is_active ?? true,
        })) as typeof result;
      } catch (error) {
        return sendDbError(reply, error);
      }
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
