import { financePost as post } from './finance-accounts.service';
import type { Currency, FreightMode } from '@/pages/purchases/purchaseMath';

export type PurchaseStatus = 'draft' | 'confirmed' | 'received' | 'cancelled';

export interface Purchase {
  id: number;
  supplierId: number;
  supplierName: string;
  orderDate: string;
  status: PurchaseStatus;
  currency: Currency;
  exchangeRate: number | null;
  exchangeRateSource: 'ptax' | 'manual' | null;
  freightSupplierId: number | null;
  freightSupplierName: string | null;
  freightMode: FreightMode | null;
  freightValue: number | null;
  expectedDelivery: string | null;
  paidOn: string | null;
  paymentAccountName: string | null;
  receivedOn: string | null;
  notes: string | null;
  itemsCount: number;
  quantity: number;
  receivedQuantity: number;
  totalBrl: number;
  openBrl: number;
  createdByEmail: string | null;
}

export interface PurchaseItem {
  id: number;
  productId: number;
  productName: string;
  productCode: string;
  quantity: number;
  unitPrice: number;
  freightShare: number;
  finalUnitCost: number;
  receivedQuantity: number;
}

export interface PurchasePayment {
  expenseId: number;
  description: string;
  amount: number;
  accountName: string | null;
  paidOn: string | null;
}

export interface SupplierOption {
  id: number;
  name: string;
  kind: 'supplier' | 'freight';
  leadTimeDays: number | null;
  isActive: boolean;
}

export interface PaymentAccountOption {
  id: number;
  name: string;
  isActive: boolean;
  openingDate: string;
}

export interface PurchaseDraft {
  id?: number;
  supplierId: number;
  orderDate: string;
  currency: Currency;
  exchangeRate: number | null;
  exchangeRateSource: 'ptax' | 'manual' | null;
  freightSupplierId: number | null;
  freightMode: FreightMode | null;
  freightValue: number | null;
  expectedDelivery: string | null;
  notes: string | null;
  items: Array<{ productId: number; quantity: number; unitPrice: number }>;
}

const n = (value: unknown) => Number(value ?? 0) || 0;
const nOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));

const toPurchase = (row: Record<string, unknown>): Purchase => ({
  id: n(row.id),
  supplierId: n(row.supplier_id),
  supplierName: String(row.supplier_name ?? ''),
  orderDate: String(row.order_date ?? ''),
  status: String(row.status ?? 'draft') as PurchaseStatus,
  currency: row.currency === 'USD' ? 'USD' : 'BRL',
  exchangeRate: nOrNull(row.exchange_rate),
  exchangeRateSource: row.exchange_rate_source === 'ptax' ? 'ptax' : row.exchange_rate_source === 'manual' ? 'manual' : null,
  freightSupplierId: nOrNull(row.freight_supplier_id),
  freightSupplierName: textOrNull(row.freight_supplier_name),
  freightMode: row.freight_mode === 'percent' ? 'percent' : row.freight_mode === 'fixed' ? 'fixed' : null,
  freightValue: nOrNull(row.freight_value),
  expectedDelivery: textOrNull(row.expected_delivery),
  paidOn: textOrNull(row.paid_on),
  paymentAccountName: textOrNull(row.payment_account_name),
  receivedOn: textOrNull(row.received_on),
  notes: textOrNull(row.notes),
  itemsCount: n(row.items_count),
  quantity: n(row.quantity),
  receivedQuantity: n(row.received_quantity),
  totalBrl: n(row.total_brl),
  openBrl: n(row.open_brl),
  createdByEmail: textOrNull(row.created_by_email)
});

export const listPurchases = async () => {
  const data = await post('/purchases/list_purchases', {}, 'Falha ao carregar as compras.');
  return {
    today: String(data?.today ?? ''),
    purchases: rows(data?.purchases).map(toPurchase),
    suppliers: rows(data?.suppliers).map(
      (row): SupplierOption => ({
        id: n(row.id),
        name: String(row.name ?? ''),
        kind: row.supplier_kind === 'freight' ? 'freight' : 'supplier',
        leadTimeDays: nOrNull(row.lead_time_days),
        isActive: row.is_active !== false
      })
    ),
    accounts: rows(data?.accounts).map(
      (row): PaymentAccountOption => ({
        id: n(row.id),
        name: String(row.name ?? ''),
        isActive: row.is_active !== false,
        openingDate: String(row.opening_date ?? '')
      })
    )
  };
};

export const getPurchase = async (id: number) => {
  const data = await post('/purchases/get_purchase', { id }, 'Falha ao carregar a compra.');
  const totals = (data?.totals ?? {}) as Record<string, unknown>;
  return {
    purchase: toPurchase((data?.purchase ?? {}) as Record<string, unknown>),
    items: rows(data?.items).map(
      (row): PurchaseItem => ({
        id: n(row.id),
        productId: n(row.product_id),
        productName: String(row.product_name ?? ''),
        productCode: String(row.product_code ?? ''),
        quantity: n(row.quantity),
        unitPrice: n(row.unit_price),
        freightShare: n(row.freight_share),
        finalUnitCost: n(row.final_unit_cost),
        receivedQuantity: n(row.received_quantity)
      })
    ),
    payments: rows(data?.payments).map(
      (row): PurchasePayment => ({
        expenseId: n(row.expense_id),
        description: String(row.description ?? ''),
        amount: n(row.amount),
        accountName: textOrNull(row.account_name),
        paidOn: textOrNull(row.paid_on)
      })
    ),
    totals: { goodsBrl: n(totals.goods_brl), freightBrl: n(totals.freight_brl), totalBrl: n(totals.total_brl) }
  };
};

export type PurchaseDetail = Awaited<ReturnType<typeof getPurchase>>;

export const getExchangeRate = async (date: string) => {
  const data = await post('/purchases/get_exchange_rate', { date }, 'Não foi possível buscar a cotação.');
  return { rate: n(data?.rate), quotedOn: String(data?.quoted_on ?? '') };
};

export const savePurchase = async (draft: PurchaseDraft) => {
  const body = {
    ...(draft.id ? { id: draft.id } : {}),
    supplier_id: draft.supplierId,
    order_date: draft.orderDate,
    currency: draft.currency,
    exchange_rate: draft.currency === 'USD' ? draft.exchangeRate : null,
    exchange_rate_source: draft.currency === 'USD' ? draft.exchangeRateSource : null,
    freight_supplier_id: draft.freightSupplierId,
    freight_mode: draft.freightSupplierId ? draft.freightMode : null,
    freight_value: draft.freightSupplierId ? draft.freightValue : null,
    expected_delivery: draft.expectedDelivery,
    notes: draft.notes,
    items: draft.items.map((item) => ({ product_id: item.productId, quantity: item.quantity, unit_price: item.unitPrice }))
  };
  const data = await post(draft.id ? '/purchases/update_purchase' : '/purchases/create_purchase', body, 'Falha ao salvar a compra.');
  return draft.id ?? n(data?.id);
};

export const deletePurchase = async (id: number) => {
  await post('/purchases/delete_purchase', { id }, 'Falha ao remover a compra.');
};

export const payPurchase = async (id: number, accountId: number, date: string) => {
  await post('/purchases/pay_purchase', { id, account_id: accountId, date }, 'Falha ao registrar o pagamento.');
};

export const undoPurchasePayment = async (id: number) => {
  await post('/purchases/undo_purchase_payment', { id }, 'Falha ao desfazer o pagamento.');
};

/** Devolve 'received' (tudo recebido) ou 'partial'. */
export const receivePurchase = async (id: number, date: string, items: Array<{ itemId: number; quantity: number }>) => {
  const data = await post(
    '/purchases/receive_purchase',
    { id, date, items: items.map((item) => ({ item_id: item.itemId, quantity: item.quantity })) },
    'Falha ao registrar o recebimento.'
  );
  return data?.status === 'received' ? 'received' : 'partial';
};

export const saveSupplierTerms = async (supplierId: number, kind: 'supplier' | 'freight', leadTimeDays: number | null) => {
  await post(
    '/suppliers/save_supplier_terms',
    { supplier_id: supplierId, supplier_kind: kind, lead_time_days: leadTimeDays },
    'Falha ao salvar o fornecedor.'
  );
};

// ── Reposição e custo por camadas ─────────────────────────────────────────────

export interface ReplenishmentRow {
  productId: number;
  name: string;
  code: string;
  brandName: string | null;
  supplierName: string | null;
  leadTimeDays: number | null;
  available: number;
  inTransit: number;
  sold30d: number;
  stockValue: number;
  nextCost: number | null;
  safetyStock: number | null;
  coverageDays: number | null;
  minOrder: number | null;
  orderMultiple: number | null;
  dailyUsage: number;
  reorderPoint: number;
  suggested: number;
  belowReorder: boolean;
  missingLeadTime: boolean;
}

export const getReplenishment = async () => {
  const data = await post('/inventory/get_replenishment', {}, 'Falha ao carregar a reposição.');
  return {
    today: String(data?.today ?? ''),
    stockValue: n(data?.stock_value),
    toBuy: n(data?.to_buy),
    flaggedItems: n(data?.flagged_items),
    errors: n(data?.errors),
    products: rows(data?.products).map(
      (row): ReplenishmentRow => ({
        productId: n(row.product_id),
        name: String(row.name ?? ''),
        code: String(row.code ?? ''),
        brandName: textOrNull(row.brand_name),
        supplierName: textOrNull(row.supplier_name),
        leadTimeDays: nOrNull(row.lead_time_days),
        available: n(row.available),
        inTransit: n(row.in_transit),
        sold30d: n(row.sold_30d),
        stockValue: n(row.stock_value),
        nextCost: nOrNull(row.next_cost),
        safetyStock: nOrNull(row.safety_stock),
        coverageDays: nOrNull(row.coverage_days),
        minOrder: nOrNull(row.min_order),
        orderMultiple: nOrNull(row.order_multiple),
        dailyUsage: n(row.daily_usage),
        reorderPoint: n(row.reorder_point),
        suggested: n(row.suggested),
        belowReorder: row.below_reorder === true,
        missingLeadTime: row.missing_lead_time === true
      })
    )
  };
};

export const saveStockParams = async (
  productId: number,
  params: { safetyStock: number | null; coverageDays: number | null; minOrder: number | null; orderMultiple: number | null }
) => {
  await post(
    '/inventory/save_stock_params',
    {
      product_id: productId,
      safety_stock: params.safetyStock,
      coverage_days: params.coverageDays,
      min_order: params.minOrder,
      order_multiple: params.orderMultiple
    },
    'Falha ao salvar os parâmetros.'
  );
};

export interface CostLayer {
  id: number;
  source: 'opening' | 'purchase' | 'return' | 'adjustment';
  layerDate: string;
  quantity: number;
  remaining: number;
  unitCost: number;
  purchaseOrderId: number | null;
}

export const getCostLayers = async (productId: number) => {
  const data = await post('/inventory/get_cost_layers', { product_id: productId }, 'Falha ao carregar o custo por compra.');
  return rows(data?.layers).map(
    (row): CostLayer => ({
      id: n(row.id),
      source: String(row.source ?? 'opening') as CostLayer['source'],
      layerDate: String(row.layer_date ?? ''),
      quantity: n(row.quantity),
      remaining: n(row.remaining),
      unitCost: n(row.unit_cost),
      purchaseOrderId: nOrNull(row.purchase_order_id)
    })
  );
};
