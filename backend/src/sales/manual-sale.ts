import { onlyDigits } from '../broadcasts/broadcasts.js';
import type { Rpc } from '../db/rpc.js';
import type { JobQueue } from '../jobs/job-queue.js';
import type { Carrier } from '../shipping/carrier.js';
import { CREATE_LABEL_JOB, labelJobKey } from '../shipping/create-label.job.js';

/** Tipo de contato padrão de cliente (o mesmo que o formulário de cadastro da Hyperflow usava). */
const DEFAULT_CONTACT_TYPE_ID = 1;

export interface ManualSaleAddress {
  zip_code?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
}

export interface ManualSaleInput {
  phone: string;
  client_name?: string | null;
  client_id?: number | string | null;
  user_id: string;
  user_phone?: string | null;
  seller_id?: number | string | null;
  seller_name?: string | null;
  catalog_id?: string | null;
  include_delivery?: boolean;
  address?: ManualSaleAddress | null;
  /** Transportadora escolhida; sem ela, a etiqueta segue a regra do estado. */
  carrier?: Carrier | null;
  products: Array<{ id: string | number; quantity: number }>;
  include_insurance?: boolean;
  insurance_value?: number;
  shipping_value?: number;
  include_discount?: boolean;
  discount_type?: string | null;
  discount_value?: number | null;
  idempotency_key: string;
}

export class ManualSaleError extends Error {}

const isCompleteAddress = (address: ManualSaleAddress | null | undefined): address is ManualSaleAddress =>
  Boolean(
    address &&
      onlyDigits(address.zip_code).length === 8 &&
      address.street?.trim() &&
      address.number?.trim() &&
      address.city?.trim() &&
      address.state?.trim(),
  );

const deliveryFields = (address: ManualSaleAddress) => ({
  p_delivery_street: address.street?.trim(),
  p_delivery_number: address.number?.trim(),
  p_delivery_neighborhood: address.neighborhood?.trim() || null,
  p_delivery_city: address.city?.trim(),
  p_delivery_state: address.state?.trim(),
  p_delivery_zip_code: onlyDigits(address.zip_code),
  p_delivery_complement: address.complement?.trim() || null,
});

/**
 * Cliente da venda: o escolhido no painel, ou o que tem este telefone, ou um novo cadastro.
 * Com entrega, o endereço informado vira o endereço de entrega do cliente — é dele que
 * a etiqueta lê (orders.get_sale_order_shipping_context).
 */
export async function resolveClient(rpc: Rpc, input: ManualSaleInput): Promise<string> {
  const address = input.include_delivery && isCompleteAddress(input.address) ? input.address : null;

  let clientId = input.client_id == null || input.client_id === '' ? null : String(input.client_id);
  if (!clientId) {
    const found = (await rpc('contacts.get_client_address_by_phone', { p_phone: onlyDigits(input.phone) })) as
      | Array<{ client_id?: number | string }>
      | null;
    clientId = found?.[0]?.client_id != null ? String(found[0].client_id) : null;
  }

  if (!clientId) {
    const name = input.client_name?.trim();
    if (!name) throw new ManualSaleError('Informe o nome do cliente para cadastrá-lo.');
    const created = (await rpc('contacts.upsert_client', {
      p_contact_type_id: DEFAULT_CONTACT_TYPE_ID,
      p_seller_id: input.seller_id == null ? null : String(input.seller_id),
      p_full_name: name,
      p_phone: onlyDigits(input.phone),
      p_contact_source: 'painel',
      ...(address ? deliveryFields(address) : {}),
    })) as { id?: number | string } | null;
    if (created?.id == null) throw new Error('Cadastro do cliente não devolveu id');
    return String(created.id);
  }

  if (address) {
    await rpc('contacts.upsert_client', { p_id: clientId, ...deliveryFields(address) });
  }
  return clientId;
}

/**
 * Sem endereço no formulário, a etiqueta usa o do cadastro: o de entrega, campo a campo com o
 * principal no lugar do nulo (o mesmo coalesce de orders.get_sale_order_shipping_context).
 * Cliente achado pelo id escolhido ou pelo telefone; sem cadastro, não há endereço salvo.
 */
async function hasSavedAddress(rpc: Rpc, input: ManualSaleInput): Promise<boolean> {
  let clientId = input.client_id == null || input.client_id === '' ? null : String(input.client_id);
  if (!clientId) {
    const found = (await rpc('contacts.get_client_address_by_phone', { p_phone: onlyDigits(input.phone) })) as
      | Array<{ client_id?: number | string }>
      | null;
    clientId = found?.[0]?.client_id != null ? String(found[0].client_id) : null;
  }
  if (!clientId) return false;

  const rows = (await rpc('contacts.get_clients', { p_page: 1, p_limit: 1, p_client_id: clientId, p_status: 'all' })) as
    | Array<Record<string, string | null | undefined>>
    | null;
  const client = rows?.[0];
  if (!client) return false;
  const field = (name: string) => client[`delivery_${name}`] ?? client[`main_${name}`] ?? '';
  return isCompleteAddress({
    zip_code: field('zip_code'),
    street: field('street'),
    number: field('number'),
    city: field('city'),
    state: field('state'),
  });
}

/**
 * Venda manual (paga na hora). Com entrega: registra a venda e agenda a etiqueta, que ao final
 * manda pagamento_aprovado (com rastreio) ou pagamento_aprovado_sem_rastreio ao cliente.
 */
export async function registerManualSale(
  { rpc, enqueue }: { rpc: Rpc; enqueue: JobQueue['enqueue'] },
  input: ManualSaleInput,
  /** Roda depois de criar a venda e antes de agendar a etiqueta (ex.: gravar a forma de pagamento). */
  afterSale?: (sale: { saleOrderId: string; paymentId: string | null }) => Promise<void>,
): Promise<{ saleOrderId: string; paymentId: string | null; labelScheduled: boolean; clientId: string }> {
  if (input.include_delivery && !isCompleteAddress(input.address) && !(await hasSavedAddress(rpc, input))) {
    throw new ManualSaleError('Informe o endereço completo para a entrega.');
  }
  const clientId = await resolveClient(rpc, input);
  const products = input.products.map((product) => ({ id: String(product.id), quantity: product.quantity }));
  const insurance = input.include_insurance ? Math.round(Number(input.insurance_value ?? 0) * 100) / 100 : 0;

  const common = {
    client_id: clientId,
    seller_id: input.seller_id == null ? null : String(input.seller_id),
    user_id: input.user_id,
    user_phone: onlyDigits(input.user_phone),
    catalog_id: input.catalog_id ?? null,
    products,
    include_insurance: Boolean(input.include_insurance),
    insurance_value: insurance,
    insurance_base_value: 0,
    insurance_rate: 0,
    include_discount: Boolean(input.include_discount),
    discount_type: input.include_discount ? (input.discount_type ?? 'fixed') : 'fixed',
    discount_value: input.include_discount ? Number(input.discount_value ?? 0) : 0,
    idempotency_key: input.idempotency_key,
  };

  const result = input.include_delivery
    ? await rpc('orders.register_manual_sale1', {
        payload: {
          value: {
            ...common,
            header_client_id: clientId,
            include_delivery: true,
            delivery_type: 'melhor_envio',
            shipping_value: Number(input.shipping_value ?? 0),
            has_address: true,
            address: input.address ?? {},
            seller_name: input.seller_name ?? null,
            send_products_to_client: false,
          },
          cast: 'jsonb',
        },
      })
    : await rpc('orders.register_manual_sale_registered_client', { payload: { value: common, cast: 'jsonb' } });

  const raw = (result as { data?: unknown } | null)?.data ?? result;
  const created = (Array.isArray(raw) ? raw[0] : raw) as {
    sale_order_id?: number | string;
    payment_id?: number | string;
    code?: string;
    message?: string;
  } | null;
  if (created?.sale_order_id == null) {
    // A função recusa com { code, message } (ex.: vendedor inativo, estoque): mensagem vai para a tela.
    if (created?.message) throw new ManualSaleError(created.message);
    throw new Error(`Venda não devolveu sale_order_id: ${JSON.stringify(result)}`);
  }
  const saleOrderId = String(created.sale_order_id);
  const paymentId = created.payment_id == null ? null : String(created.payment_id);
  if (afterSale) await afterSale({ saleOrderId, paymentId });

  let labelScheduled = false;
  if (input.include_delivery) {
    // A mesma venda reenviada (mesma idempotency_key) devolve o mesmo pedido: a chave impede 2 etiquetas.
    await enqueue(
      CREATE_LABEL_JOB,
      { sale_order_id: saleOrderId, source: 'manual_sale', ...(input.carrier ? { carrier: input.carrier } : {}) },
      { dedupeKey: labelJobKey(saleOrderId), maxAttempts: 12 },
    );
    labelScheduled = true;
  }

  return { saleOrderId, paymentId, labelScheduled, clientId };
}
