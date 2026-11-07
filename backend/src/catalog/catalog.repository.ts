import type { Pool } from 'pg';

type FieldType = 'text' | 'bigint' | 'numeric' | 'boolean' | 'integer';

// Parâmetros de catalog.update_product1, na ordem da assinatura (os mesmos nomes que o front envia).
export const PRODUCT_UPDATE_FIELDS: Array<[string, FieldType]> = [
  ['id', 'bigint'],
  ['code', 'text'],
  ['name', 'text'],
  ['supplier_id', 'bigint'],
  ['group_id', 'bigint'],
  ['cost_price', 'numeric'],
  ['sale_price', 'numeric'],
  ['margin_percent', 'numeric'],
  ['description', 'text'],
  ['brand_id', 'bigint'],
  ['barcode', 'text'],
  ['product_type', 'text'],
  ['unit_type', 'text'],
  ['is_service', 'boolean'],
  ['minimum_stock', 'numeric'],
  ['notes', 'text'],
  ['image_url', 'text'],
  ['is_active', 'boolean'],
  ['replenishment_interval_days', 'integer'],
  ['replenishment_cadence_label', 'text'],
  ['replenishment_reminder_lead_days', 'integer'],
  ['replenishment_is_recurring', 'boolean'],
  ['replenishment_notes', 'text'],
];

/** Campos do formulário de cadastro: os mesmos de update_product1, sem o id. */
export type NewProduct = Record<string, unknown> & {
  name: string;
  code: string;
  supplier_id: string;
  group_id: string;
  cost_price: number;
  margin_percent: number;
};

export interface ProductListFilter {
  search: string | null;
  groupId: string | null;
  supplierId: string | null;
  isActive: boolean | null;
  limit: number;
  offset: number;
}

export interface CatalogRepository {
  listProducts(filter: ProductListFilter): Promise<unknown>;
  searchProducts(search: string, limit: number): Promise<unknown>;
  updateProduct(fields: Record<string, unknown>): Promise<unknown>;
  softDeleteProduct(productId: string): Promise<unknown>;
  listActiveBrands(limit: number, page: number): Promise<unknown>;
  deactivateBrand(brandId: string): Promise<unknown>;
  getProductGroups(input: { limit: number; page: number }): Promise<unknown>;
  createProductGroup(input: { name: string; description: string | null; isActive: boolean }): Promise<unknown>;
  updateMinimumStock(productId: string, minimumStock: number): Promise<void>;
  getMetaProducts(search: string | null): Promise<unknown>;
  createBrand(input: { name: string; description: string | null; logoUrl: string | null; isActive: boolean }): Promise<unknown>;
  /** null se a marca não existe (ou foi excluída). */
  updateBrand(
    brandId: string,
    input: { name: string; description: string | null; logoUrl: string | null; isActive: boolean },
  ): Promise<unknown>;
  createProduct(input: NewProduct): Promise<unknown>;
  /**
   * after roda na mesma transação, com o resultado da função (ex.: gravar a forma de pagamento).
   * Se after falhar, a venda inteira é desfeita.
   */
  registerManualSale(
    payload: Record<string, unknown>,
    after?: (db: Pick<Pool, 'query'>, result: unknown) => Promise<void>,
  ): Promise<unknown>;
}

const cast = (type: FieldType) => (type === 'text' ? '' : `::${type}`);
const LIST = (call: string) => `select coalesce(jsonb_agg(t), '[]'::jsonb) as result from ${call} t`;

// update_product1 não tem padrões: todos os 23 campos vão (null quando ausentes ou vazios).
const UPDATE_PRODUCT_CALL = `catalog.update_product1(${PRODUCT_UPDATE_FIELDS.map(([name, type], i) => `${name} => $${i + 1}${cast(type)}`).join(', ')})`;
const updateProductParams = (fields: Record<string, unknown>) =>
  PRODUCT_UPDATE_FIELDS.map(([name]) => (fields[name] === undefined || fields[name] === '' ? null : fields[name]));

// Só chama funções existentes do schema catalog.
export function createPgCatalogRepository(db: Pick<Pool, 'query' | 'connect'>): CatalogRepository {
  const result = async (sql: string, params: unknown[]) => {
    const { rows } = await db.query(sql, params);
    return rows[0]?.result ?? null;
  };
  const list = async (sql: string, params: unknown[]) => (await result(sql, params)) ?? [];

  return {
    // list_products não pagina: limit/offset aplicados aqui, na ordem que a função devolve.
    listProducts: ({ search, groupId, supplierId, isActive, limit, offset }) =>
      list(
        "select coalesce(jsonb_agg(to_jsonb(t) - 'ordinality' order by t.ordinality), '[]'::jsonb) as result from (select * from catalog.list_products(p_search => $1, p_group_id => $2::bigint, p_supplier_id => $3::bigint, p_is_active => $4::boolean) with ordinality order by ordinality limit $5 offset $6) t",
        [search, groupId, supplierId, isActive, limit, offset],
      ),

    searchProducts: (search, limit) =>
      list(LIST('catalog.search_products(p_search => $1, p_limit => $2)'), [search, limit]),

    updateProduct: (fields) => list(LIST(UPDATE_PRODUCT_CALL), updateProductParams(fields)),

    softDeleteProduct: (productId) =>
      result('select to_jsonb(t) as result from catalog.soft_delete_product(p_product_id => $1::bigint) t', [productId]),

    listActiveBrands: (limit, page) => list(LIST('catalog.list_active_brands(p_limit => $1, p_page => $2)'), [limit, page]),

    // A função recebe o corpo inteiro como jsonb e lê o "id".
    deactivateBrand: (brandId) =>
      result('select catalog.deactivate_brand_service_role($1::jsonb) as result', [JSON.stringify({ id: brandId })]),

    // Versão sem p_client_id (a outra sobrecarga é idêntica e ignora o parâmetro).
    getProductGroups: ({ limit, page }) =>
      list(LIST('catalog.get_product_groups(p_limit => $1, p_page => $2)'), [limit, page]),

    createProductGroup: ({ name, description, isActive }) =>
      result('select catalog.create_product_group(p_name => $1, p_description => $2, p_is_active => $3::boolean) as result', [
        name,
        description,
        isActive,
      ]),

    async updateMinimumStock(productId, minimumStock) {
      await db.query(
        'select catalog.update_minimum_stock_service_role(product_id => $1::bigint, minimum_stock => $2::numeric) as result',
        [productId, minimumStock],
      );
    },

    // Produtos do catálogo da Meta com estoque, para a tela de envio de catálogo / venda manual.
    getMetaProducts: (search) =>
      list(LIST('catalog.get_available_meta_catalog_products(p_search => $1)'), [search]),

    // Recusa nome repetido com RAISE ('Já existe uma marca com esse nome').
    createBrand: ({ name, description, logoUrl, isActive }) =>
      result(
        'select to_jsonb(t) as result from catalog.create_brand(p_name => $1, p_description => $2, p_logo_url => $3, p_is_active => $4::boolean) t',
        [name, description, logoUrl, isActive],
      ),

    // Não existe função de edição de marca no banco (a Hyperflow criava uma duplicada ao salvar).
    updateBrand: (brandId, { name, description, logoUrl, isActive }) =>
      result(
        `update catalog.brands
            set name = $2, description = $3, logo_url = $4, is_active = $5, updated_at = now()
          where id = $1::bigint and not is_deleted
          returning to_jsonb(brands.*) as result`,
        [brandId, name, description, logoUrl, isActive],
      ),

    // create_product só aceita 6 campos (e calcula o preço de venda por markup); em seguida
    // update_product1 grava o formulário inteiro, como na edição. Uma transação: se qualquer
    // passo falhar (ex.: código ou código de barras repetido), o produto não é criado.
    async createProduct(fields) {
      const client = await db.connect();
      try {
        await client.query('begin');
        const { rows } = await client.query(
          'select t.id from catalog.create_product(p_name => $1, p_code => $2, p_supplier_id => $3::bigint, p_group_id => $4::bigint, p_cost_price => $5::numeric, p_margin_percent => $6::numeric) t',
          [fields.name, fields.code, fields.supplier_id, fields.group_id, fields.cost_price, fields.margin_percent],
        );
        const updated = await client.query(
          `select to_jsonb(t) as result from ${UPDATE_PRODUCT_CALL} t`,
          updateProductParams({ ...fields, id: rows[0].id }),
        );
        await client.query('commit');
        return updated.rows[0]?.result ?? null;
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },

    // Valida cliente, vendedor, estoque, seguro e desconto; em erro devolve { message, code } sem lançar.
    async registerManualSale(payload, after) {
      if (!after) return result('select orders.register_manual_sale($1::jsonb) as result', [JSON.stringify(payload)]);
      const client = await db.connect();
      try {
        await client.query('begin');
        const { rows } = await client.query('select orders.register_manual_sale($1::jsonb) as result', [JSON.stringify(payload)]);
        const created = rows[0]?.result ?? null;
        await after(client, created);
        await client.query('commit');
        return created;
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
