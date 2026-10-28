import { enqueueBroadcast, firstName, onlyDigits } from '../broadcasts/broadcasts.js';
import type { JobHandler } from '../jobs/worker.js';
import { PermanentJobError } from '../jobs/worker.js';
import type { MelhorEnvioShippingClient } from '../melhor-envio/melhor-envio.client.js';
import { type Carrier, carrierLabel, extractTracking, isCarrier, NoCarrierError, normalizeState, normalizeText, quotePrice, selectQuote } from './carrier.js';
import type { CarrierChoices } from './carrier-choices.js';
import type { Shipment, ShippingContext, ShippingRepository } from './shipping.repository.js';

export const CREATE_LABEL_JOB = 'shipping.create_label';

/** Uma tarefa de etiqueta por pedido: venda, pagamento e reenvio usam a mesma chave. */
export const labelJobKey = (saleOrderId: string) => `label:${saleOrderId}`;

// Embalagem padrão usada pela operação (mesmas medidas do fluxo da Hyperflow).
const PACKAGE = { height: 8, width: 11, length: 16, weight: 0.1 };
const INSURANCE_CAP = 100;

export interface CreateLabelDeps {
  repo: ShippingRepository;
  melhorEnvio: MelhorEnvioShippingClient;
  /** E-mail usado quando o cliente não tem e-mail (o Melhor Envio exige um). */
  fallbackEmail: string;
  sleep?: (ms: number) => Promise<void>;
  pollAttempts?: number;
  pollDelayMs?: number;
  /** Escolhas do "Enviar catálogo" (por telefone); sem isto, só a venda manual escolhe. */
  carrierChoices?: Pick<CarrierChoices, 'find' | 'clear'>;
  /** Transportadora de cada estado (tela Envios); sem isto, a regra fixa do código. */
  carrierForState?: (state: string) => Promise<Carrier>;
}

const money = (value: unknown) => Number(value ?? 0) || 0;

/**
 * Itens declarados ao Melhor Envio: quantidade e valor reais de cada item, descrito pela
 * categoria do produto no catálogo (grupo de produto) em vez do nome comercial.
 * Sem categoria cadastrada, vai "Produto". (O fluxo antigo declarava tudo como "Placa de Cell"
 * a R$ 180 — não foi portado.)
 */
export function declaredProducts(context: ShippingContext, categories: Map<string, string> = new Map()) {
  const items = context.items ?? [];
  const total = money(context.sale_order?.total_amount);
  const totalQuantity = items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0) || 1;

  return items.map((item) => {
    const quantity = Number(item.quantity) || 1;
    const unit =
      money(item.unit_price) || money(item.price) || money(item.sale_price) ||
      (money(item.total_amount) || money(item.subtotal)) / quantity ||
      total / totalQuantity;
    const name = categories.get(String(item.product_id ?? '')) || 'Produto';
    return { name, quantity, unitary_value: Math.round(unit * 100) / 100, ...PACKAGE };
  });
}

function requireContext(context: ShippingContext | null, saleOrderId: string) {
  if (!context) throw new PermanentJobError(`Pedido ${saleOrderId} sem contexto de envio`);
  const { sender, client, delivery_address: address, items } = context;
  if (!sender) throw new PermanentJobError(`Pedido ${saleOrderId}: remetente não encontrado`);
  if (!client) throw new PermanentJobError(`Pedido ${saleOrderId}: cliente não encontrado`);
  if (!address) throw new PermanentJobError(`Pedido ${saleOrderId}: endereço de entrega não encontrado`);
  if (!Array.isArray(items) || items.length === 0) throw new PermanentJobError(`Pedido ${saleOrderId}: sem itens`);
  return { sender, client, address, items };
}

export function createLabelHandler({
  repo,
  melhorEnvio,
  fallbackEmail,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  pollAttempts = 12,
  pollDelayMs = 5_000,
  carrierChoices,
  carrierForState,
}: CreateLabelDeps): JobHandler {
  return async (payload, { enqueue }) => {
    const saleOrderId = String(payload.sale_order_id ?? '');
    if (!/^\d+$/.test(saleOrderId)) throw new PermanentJobError(`sale_order_id inválido: ${saleOrderId}`);
    // Transportadora escolhida na venda manual; sem ela, a do "Enviar catálogo"; sem nenhuma, a regra do estado.
    const rawCarrier = payload.carrier;
    if (rawCarrier != null && !isCarrier(rawCarrier)) throw new PermanentJobError(`Transportadora inválida: ${String(rawCarrier)}`);
    let chosenCarrier: Carrier | undefined = isCarrier(rawCarrier) ? rawCarrier : undefined;
    let carrierSource: 'venda' | 'catalogo' | 'estado' | null = chosenCarrier ? 'venda' : null;

    let shipment = await repo.getShipment(saleOrderId);
    if (shipment?.stage === 'saved') return { already_done: true, tracking_code: shipment.trackingCode };

    const context = await repo.context(saleOrderId);
    const { sender, client, address } = requireContext(context, saleOrderId);
    const destinationState = normalizeState(address.state);
    const customer = { phone: onlyDigits(client.phone), name: firstName(client.full_name) };

    const save = async (next: Shipment) => {
      await repo.saveShipment(next);
      shipment = next;
    };

    // 1. Cota e coloca no carrinho (uma vez só por pedido).
    if (!shipment) {
      // Enquanto a Hyperflow ainda recebe webhooks, ela pode ter gerado a etiqueta (e avisado o cliente).
      const elsewhere = await repo.existingMelhorEnvioOrder(saleOrderId);
      if (elsewhere) return { already_shipped: true, melhor_envio_order_id: elsewhere };

      const productIds = (context!.items ?? []).map((item) => String(item.product_id ?? '')).filter(Boolean);
      const products = declaredProducts(context!, await repo.productCategories(productIds));
      const volumes = [{ ...PACKAGE }];
      const quotes = await melhorEnvio.calculate({
        from: { postal_code: onlyDigits(sender.postal_code) },
        to: { postal_code: onlyDigits(address.zip_code) },
        products,
        volumes,
        options: { receipt: false, own_hand: false, collect: false },
      });

      if (!chosenCarrier && carrierChoices && customer.phone) {
        const fromCatalog = await carrierChoices.find(customer.phone);
        if (fromCatalog) {
          chosenCarrier = fromCatalog;
          carrierSource = 'catalogo';
        }
      }

      if (!chosenCarrier && carrierForState) {
        chosenCarrier = await carrierForState(destinationState);
        carrierSource = 'estado';
      }

      let selection;
      try {
        selection = selectQuote(quotes, destinationState, chosenCarrier);
      } catch (error) {
        if (error instanceof NoCarrierError) {
          // O cliente pagou: avisa que o rastreio vem depois; a equipe resolve o frete manualmente.
          if (customer.phone) {
            await enqueueBroadcast(enqueue, 'pagamento_aprovado_sem_rastreio', { ...customer, sale_order_id: saleOrderId }, saleOrderId);
          }
          throw new PermanentJobError(error.message);
        }
        throw error;
      }

      const cart = await melhorEnvio.addToCart({
        service: Number(selection.quote.id),
        from: {
          name: sender.name,
          phone: onlyDigits(sender.phone),
          document: onlyDigits(sender.document),
          address: sender.address,
          number: sender.number,
          district: sender.district,
          city: sender.city,
          state_abbr: normalizeState(sender.state_abbr),
          country_id: 'BR',
          postal_code: onlyDigits(sender.postal_code),
        },
        to: {
          name: client.full_name,
          phone: onlyDigits(client.phone),
          email: client.email || fallbackEmail,
          document: onlyDigits(client.cpf),
          address: address.street,
          number: address.number,
          // Limite do Melhor Envio: 64 caracteres.
          complement: String(address.complement ?? '').slice(0, 64),
          district: address.neighborhood,
          city: address.city,
          state_abbr: destinationState,
          country_id: 'BR',
          postal_code: onlyDigits(address.zip_code),
        },
        products,
        volumes,
        options: {
          insurance_value: Math.min(money(context!.sale_order?.total_amount), INSURANCE_CAP),
          receipt: false,
          own_hand: false,
          collect: false,
        },
      });

      await save({
        saleOrderId,
        stage: 'carted',
        melhorEnvioOrderId: cart.id,
        carrierRule: selection.rule,
        selectedQuote: selection.quote as Record<string, unknown>,
        trackingCode: null,
        data: { cart, destination_state: destinationState, chosen_carrier: chosenCarrier ?? null, carrier_source: carrierSource },
      });
      // A escolha do catálogo vale para um pedido só: o próximo volta para a regra.
      if (carrierSource === 'catalogo') await carrierChoices!.clear(customer.phone);
    }

    const current = () => shipment!;
    const orderId = current().melhorEnvioOrderId;

    // 2. Paga o frete — só se o Melhor Envio ainda não registrou o pagamento.
    if (current().stage === 'carted') {
      const order = await melhorEnvio.getOrder(orderId);
      const status = normalizeText(order.status);
      if (status === 'canceled' || status === 'cancelled') {
        throw new PermanentJobError(`Envio ${orderId} cancelado no Melhor Envio`);
      }
      const checkout = status === 'pending' || !status ? await melhorEnvio.checkout(orderId) : { skipped: status };
      await save({ ...current(), stage: 'purchased', data: { ...current().data, checkout } });
    }

    // 3. Gera a etiqueta e espera ficar pronta.
    if (current().stage === 'purchased') {
      let order = await melhorEnvio.getOrder(orderId);
      if (!order.generated_at) {
        const generate = await melhorEnvio.generate(orderId);
        current().data.generate = generate;
        for (let attempt = 1; attempt <= pollAttempts && !order.generated_at; attempt++) {
          await sleep(pollDelayMs);
          order = await melhorEnvio.getOrder(orderId);
          const failed = (order.generated_key as { failed_at?: unknown } | undefined)?.failed_at;
          if (failed) throw new Error(`Falha ao gerar etiqueta ${orderId}: ${JSON.stringify(order.generated_key)}`);
        }
      }
      // Ainda gerando: a próxima tentativa continua daqui, sem comprar de novo.
      if (!order.generated_at) throw new Error(`Etiqueta ${orderId} ainda não gerada`);
      await save({ ...current(), stage: 'generated', data: { ...current().data, order } });
    }

    // 4. Rastreio e gravação no pedido.
    const order = (current().data.order ?? (await melhorEnvio.getOrder(orderId))) as Record<string, unknown>;
    const trackingResponse = await melhorEnvio.tracking([orderId]).catch(() => ({}));
    const tracking = extractTracking(order, trackingResponse, orderId);
    const quote = current().selectedQuote ?? {};
    const files = (order.files ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const trackingUrl = tracking.code ? `https://www.melhorrastreio.com.br/rastreio/${tracking.code}` : null;

    await repo.saveShippingResponse(saleOrderId, quote, {
      ...(current().data.cart as Record<string, unknown>),
      checkout: current().data.checkout,
      generate: current().data.generate,
      order,
      tracking_response: trackingResponse,
      destination_state: destinationState,
      carrier_rule: current().carrierRule,
      selected_carrier: (quote.company as { name?: string } | undefined)?.name ?? null,
      selected_service: quote.name ?? quote.service ?? null,
      tracking_code: tracking.code,
      tracking_url: trackingUrl,
      generation_completed: Boolean(order.generated_at),
      melhor_envio_order_id: order.id ?? orderId,
      melhor_envio_protocol: order.protocol ?? null,
      melhor_envio_purchase_id: order.purchase_id ?? null,
      melhor_envio_self_tracking: order.self_tracking ?? null,
      label_pdf_url: files['1']?.pdf ?? null,
      label_jpeg_url: files['1']?.jpeg ?? null,
      label_zpl_url: files['1']?.zpl ?? null,
      payment: payload.payment ?? null,
    });
    await save({ ...current(), stage: 'saved', trackingCode: tracking.code });

    // 5. Mensagem ao cliente, só depois de tudo gravado.
    if (customer.phone) {
      if (tracking.code) {
        // Campos do template pagamento_aprovado na Hyperflow (os mesmos que o fluxo antigo mandava).
        await enqueueBroadcast(
          enqueue,
          'pagamento_aprovado',
          {
            phone: customer.phone,
            first_name: customer.name,
            order_id: saleOrderId,
            track_id: tracking.code,
            transportadora: carrierLabel(quote),
          },
          saleOrderId,
        );
      } else {
        await enqueueBroadcast(enqueue, 'pagamento_aprovado_sem_rastreio', { ...customer, sale_order_id: saleOrderId }, saleOrderId);
      }
    }

    return {
      sale_order_id: saleOrderId,
      melhor_envio_order_id: orderId,
      carrier_rule: current().carrierRule,
      price: quotePrice(quote),
      tracking_code: tracking.code,
      tracking_source: tracking.source,
    };
  };
}
