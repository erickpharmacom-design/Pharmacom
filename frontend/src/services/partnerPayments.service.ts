import {
  backendClientId,
  fetchWithAuth,
  getAccessToken,
  getErrorMessage,
  notifyUnauthorized,
  partnersWebsiteHost
} from '@/lib/api';
import type { PartnerProfileType } from '@/services/athletes.service';

const DEFAULT_GET_PARTNER_PAYMENT_PRODUCTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_partner_payment_products';
const GET_PARTNER_PAYMENT_PRODUCTS_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/get_partner_payment_products`
  : DEFAULT_GET_PARTNER_PAYMENT_PRODUCTS_ENDPOINT;

const DEFAULT_GET_PARTNER_PAYMENT_ACCOUNTS_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_partner_payment_accounts';
const GET_PARTNER_PAYMENT_ACCOUNTS_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/get_partner_payment_accounts`
  : DEFAULT_GET_PARTNER_PAYMENT_ACCOUNTS_ENDPOINT;

const DEFAULT_GET_PARTNER_FINANCIAL_SUMMARY_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_partner_financial_summary';
const GET_PARTNER_FINANCIAL_SUMMARY_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/get_partner_financial_summary`
  : DEFAULT_GET_PARTNER_FINANCIAL_SUMMARY_ENDPOINT;

const DEFAULT_GET_PARTNER_PAYMENT_HISTORY_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/get_partner_payment_history';
const GET_PARTNER_PAYMENT_HISTORY_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/get_partner_payment_history`
  : DEFAULT_GET_PARTNER_PAYMENT_HISTORY_ENDPOINT;

const DEFAULT_CREATE_PARTNER_PRODUCT_PAYMENT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_partner_product_payment';
const CREATE_PARTNER_PRODUCT_PAYMENT_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/create_partner_product_payment`
  : DEFAULT_CREATE_PARTNER_PRODUCT_PAYMENT_ENDPOINT;

const DEFAULT_CREATE_PARTNER_CASH_PAYMENT_ENDPOINT =
  'https://runtime.hyperflowapis.global/api/dbplpR18g/website/contacts/create_partner_cash_payment';
const CREATE_PARTNER_CASH_PAYMENT_ENDPOINT = partnersWebsiteHost
  ? `${partnersWebsiteHost}/contacts/create_partner_cash_payment`
  : DEFAULT_CREATE_PARTNER_CASH_PAYMENT_ENDPOINT;

export type PartnerPaymentType = 'product' | 'cash';

export interface PartnerAgreementSummary {
  agreementId: string;
  totalAmount: number;
  totalPaid: number;
  paidInProducts: number;
  paidInCash: number;
  remainingBalance: number;
  paymentsCount: number;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  notes: string;
  createdAt: string | null;
}

export interface PartnerFinancialSummaryResponse {
  partner: { id: string; name: string; profileType: PartnerProfileType } | null;
  agreements: PartnerAgreementSummary[];
}

/**
 * Acordo "vigente" de um parceiro: prioriza o ativo com saldo em aberto e,
 * na ausência de um, cai para o mais recente. Usado tanto para decidir qual
 * acordo mostrar no financeiro quanto para inicializar retirada/vencimento
 * (starts_at/ends_at) ao editar um parceiro.
 */
export const selectCurrentPartnerAgreement = (
  agreements: PartnerAgreementSummary[]
): PartnerAgreementSummary | null => {
  if (!agreements.length) return null;

  const activeWithBalance = agreements.find((agreement) => agreement.status === 'active' && agreement.remainingBalance > 0);
  if (activeWithBalance) return activeWithBalance;

  const sorted = [...agreements].sort((a, b) => {
    const left = a.createdAt ?? a.startsAt ?? '';
    const right = b.createdAt ?? b.startsAt ?? '';
    return right.localeCompare(left);
  });

  return sorted[0];
};

export interface PartnerPaymentProduct {
  productId: string;
  productName: string;
  shortName: string;
  brandId: string;
  brandName: string;
  costPrice: number;
  salePrice: number;
  stockQuantity: number;
  isAvailable: boolean;
  imageUrl: string;
}

export interface PartnerPaymentAccount {
  accountId: string;
  accountName: string;
  accountType: string;
  openingBalance: number;
  totalIn: number;
  totalOut: number;
  currentBalance: number;
  isActive: boolean;
}

export interface PartnerPaymentHistoryProductItem {
  itemId: string;
  productId: string;
  productName: string;
  shortName: string;
  brandId: string;
  brandName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  imageUrl: string;
}

export interface PartnerProductPaymentDetails {
  itemsCount: number;
  items: PartnerPaymentHistoryProductItem[];
}

export interface PartnerCashPaymentDetails {
  accountId: string;
  description: string;
  accountName: string;
  accountType: string;
}

export interface PartnerPaymentHistoryItem {
  paymentId: string;
  paymentType: PartnerPaymentType;
  amount: number;
  notes: string;
  occurredAt: string | null;
  createdAt: string | null;
  product: PartnerProductPaymentDetails | null;
  cash: PartnerCashPaymentDetails | null;
}

export interface CreatePartnerProductPaymentItemInput {
  productId: string;
  quantity: number;
}

export interface CreatePartnerProductPaymentPayload {
  agreementId: string;
  partnerId: string;
  items: CreatePartnerProductPaymentItemInput[];
  notes?: string;
  userId?: string;
}

export interface CreatePartnerCashPaymentPayload {
  agreementId: string;
  partnerId: string;
  accountId: string;
  amount: number;
  notes?: string;
  userId?: string;
}

export class PartnerPaymentApiError extends Error {
  reason: string;

  constructor(reason: string, message: string) {
    super(message);
    this.name = 'PartnerPaymentApiError';
    this.reason = reason;
  }
}

const PARTNER_PAYMENT_ERROR_MESSAGES: Record<string, string> = {
  invalid_agreement_id: 'Acordo inválido. Atualize a página e tente novamente.',
  agreement_id_required: 'Selecione um acordo para continuar.',
  invalid_partner_id: 'Parceiro inválido. Atualize a página e tente novamente.',
  partner_id_required: 'Parceiro inválido. Atualize a página e tente novamente.',
  partner_not_found: 'Parceiro não encontrado.',
  partner_not_found_or_inactive: 'Parceiro não encontrado ou inativo.',
  agreement_not_found: 'Acordo não encontrado.',
  agreement_not_found_for_partner: 'Este acordo não pertence a este parceiro.',
  agreement_partner_mismatch: 'Este acordo não pertence a este parceiro.',
  agreement_not_active: 'Este acordo não está ativo para receber novos pagamentos.',
  agreement_without_balance: 'Este acordo não possui saldo pendente.',
  payment_exceeds_agreement_balance: 'O pagamento ultrapassa o saldo disponível deste acordo.',
  invalid_items_json: 'Não foi possível enviar os produtos selecionados. Tente novamente.',
  items_must_be_array: 'Não foi possível enviar os produtos selecionados. Tente novamente.',
  items_required: 'Selecione ao menos um produto para continuar.',
  invalid_item_format: 'Um dos produtos selecionados está com formato inválido.',
  invalid_item_values: 'Um dos produtos selecionados possui valores inválidos.',
  product_id_required: 'Selecione um produto válido.',
  invalid_product_quantity: 'Informe uma quantidade válida para o produto.',
  product_not_found: 'Um dos produtos selecionados não foi encontrado.',
  product_not_available: 'Um dos produtos selecionados não está disponível.',
  product_without_cost_price: 'Este produto não possui custo cadastrado e não pode ser utilizado.',
  stock_balance_not_found: 'Não foi possível verificar o estoque de um dos produtos.',
  insufficient_stock: 'O estoque de um dos produtos foi alterado. Atualize os produtos e tente novamente.',
  partner_payment_movement_type_not_found: 'Não foi possível registrar o movimento de estoque. Tente novamente.',
  invalid_account_id: 'Conta financeira inválida.',
  account_id_required: 'Selecione uma conta para continuar.',
  invalid_amount: 'Informe um valor válido para o pagamento.',
  amount_must_be_positive: 'O valor do pagamento deve ser maior que zero.',
  financial_account_not_found: 'Conta financeira não encontrada.',
  financial_account_inactive: 'A conta financeira selecionada está inativa.',
  insufficient_financial_account_balance: 'A conta selecionada não possui saldo suficiente.',
  financial_transaction_conflict: 'Não foi possível concluir a transação. Tente novamente.',
  invalid_user_id: 'Usuário inválido. Faça login novamente.',
  user_not_found: 'Usuário não encontrado. Faça login novamente.',
  unexpected_error: 'Não foi possível concluir a operação. Tente novamente.'
};

export const mapPartnerPaymentErrorReason = (reason?: string | null): string =>
  (reason && PARTNER_PAYMENT_ERROR_MESSAGES[reason]) || PARTNER_PAYMENT_ERROR_MESSAGES.unexpected_error;

const requestWithPartnerPaymentsMiddleware = async ({
  endpoint,
  body
}: {
  endpoint: string;
  body: BodyInit;
}) => {
  if (!backendClientId) {
    throw new PartnerPaymentApiError('unexpected_error', mapPartnerPaymentErrorReason('unexpected_error'));
  }

  const accessToken = getAccessToken();
  if (!accessToken) {
    notifyUnauthorized();
    throw new PartnerPaymentApiError('unexpected_error', 'Sessão encerrada. Faça login novamente.');
  }

  const response = await fetchWithAuth(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId,
      Authorization: `Bearer ${accessToken}`
    },
    body
  });

  if (response.status === 401) {
    notifyUnauthorized();
    throw new PartnerPaymentApiError('unexpected_error', 'Sessão encerrada. Faça login novamente.');
  }

  return response;
};

// Mesmo padrão de extractRecordList usado em athletes.service.ts (listAthletes).
const extractRecordList = (
  data: unknown,
  nestedArrayKeys: string[] = []
): Record<string, unknown>[] | null => {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (!data || typeof data !== 'object') return null;

  const source = data as Record<string, unknown>;
  if (Array.isArray(source.body)) return source.body as Record<string, unknown>[];
  if (Array.isArray(source.payload)) return source.payload as Record<string, unknown>[];

  const returned = source.return;
  if (Array.isArray(returned)) return returned as Record<string, unknown>[];
  if (returned && typeof returned === 'object') {
    const returnedValue = returned as Record<string, unknown>;
    for (const key of nestedArrayKeys) {
      if (Array.isArray(returnedValue[key])) return returnedValue[key] as Record<string, unknown>[];
    }
    if (Array.isArray(returnedValue.items)) return returnedValue.items as Record<string, unknown>[];
  }

  return null;
};

const readRecordOrNull = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const pickString = (record: Record<string, unknown>, keys: string[]): string => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
};

const pickNumber = (record: Record<string, unknown>, keys: string[]): number => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
};

const pickDate = (record: Record<string, unknown>, keys: string[]): string | null => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
};

const normalizeProfileType = (value: unknown): PartnerProfileType =>
  value === 'influencer' ? 'influencer' : 'athlete';

const mapPartnerPaymentProduct = (record: Record<string, unknown>): PartnerPaymentProduct => ({
  productId: pickString(record, ['product_id']),
  productName: pickString(record, ['product_name']),
  shortName: pickString(record, ['short_name']),
  brandId: pickString(record, ['brand_id']),
  brandName: pickString(record, ['brand_name']),
  costPrice: pickNumber(record, ['cost_price']),
  salePrice: pickNumber(record, ['sale_price']),
  stockQuantity: pickNumber(record, ['stock_quantity']),
  isAvailable: record.is_available !== false,
  imageUrl: pickString(record, ['image_url'])
});

export const getPartnerPaymentProducts = async (): Promise<PartnerPaymentProduct[]> => {
  const response = await requestWithPartnerPaymentsMiddleware({
    endpoint: GET_PARTNER_PAYMENT_PRODUCTS_ENDPOINT,
    body: JSON.stringify({})
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['products']);

  if (!response.ok || !records) {
    throw new PartnerPaymentApiError(
      'unexpected_error',
      getErrorMessage(data) || mapPartnerPaymentErrorReason('unexpected_error')
    );
  }

  return records.map(mapPartnerPaymentProduct).filter((product) => product.productId);
};

const mapPartnerPaymentAccount = (record: Record<string, unknown>): PartnerPaymentAccount => ({
  accountId: pickString(record, ['account_id']),
  accountName: pickString(record, ['account_name']),
  accountType: pickString(record, ['account_type']),
  openingBalance: pickNumber(record, ['opening_balance']),
  totalIn: pickNumber(record, ['total_in']),
  totalOut: pickNumber(record, ['total_out']),
  currentBalance: pickNumber(record, ['current_balance']),
  isActive: record.is_active !== false
});

export const getPartnerPaymentAccounts = async (): Promise<PartnerPaymentAccount[]> => {
  const response = await requestWithPartnerPaymentsMiddleware({
    endpoint: GET_PARTNER_PAYMENT_ACCOUNTS_ENDPOINT,
    body: JSON.stringify({})
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const records = extractRecordList(data, ['accounts']);

  if (!response.ok || !records) {
    throw new PartnerPaymentApiError(
      'unexpected_error',
      getErrorMessage(data) || mapPartnerPaymentErrorReason('unexpected_error')
    );
  }

  return records.map(mapPartnerPaymentAccount).filter((account) => account.accountId);
};

const mapPartnerAgreementSummary = (record: Record<string, unknown>): PartnerAgreementSummary => ({
  agreementId: pickString(record, ['agreement_id']),
  totalAmount: pickNumber(record, ['total_amount']),
  totalPaid: pickNumber(record, ['total_paid']),
  paidInProducts: pickNumber(record, ['paid_in_products']),
  paidInCash: pickNumber(record, ['paid_in_cash']),
  remainingBalance: pickNumber(record, ['remaining_balance']),
  paymentsCount: pickNumber(record, ['payments_count']),
  status: pickString(record, ['status']) || 'unknown',
  startsAt: pickDate(record, ['starts_at']),
  endsAt: pickDate(record, ['ends_at']),
  notes: pickString(record, ['notes']),
  createdAt: pickDate(record, ['created_at'])
});

// Mesmo padrão de getSalePartnerLinkContext em athletes.service.ts: o JSON
// retornado já É o registro (sem envelope payload[]).
export const getPartnerFinancialSummary = async (
  partnerId: string
): Promise<PartnerFinancialSummaryResponse> => {
  const response = await requestWithPartnerPaymentsMiddleware({
    endpoint: GET_PARTNER_FINANCIAL_SUMMARY_ENDPOINT,
    body: JSON.stringify({ p_partner_id: partnerId })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const record = readRecordOrNull(data);

  if (!response.ok || !record || record.success === false) {
    const reason = typeof record?.reason === 'string' ? record.reason : undefined;
    throw new PartnerPaymentApiError(
      reason || 'unexpected_error',
      reason ? mapPartnerPaymentErrorReason(reason) : getErrorMessage(data) || mapPartnerPaymentErrorReason()
    );
  }

  const partnerRecord = readRecordOrNull(record.partner);
  const agreements = extractRecordList(record.agreements) ?? [];

  return {
    partner: partnerRecord
      ? {
          id: pickString(partnerRecord, ['id', 'partner_id']),
          name: pickString(partnerRecord, ['name']),
          profileType: normalizeProfileType(partnerRecord.profile_type)
        }
      : null,
    agreements: agreements.map(mapPartnerAgreementSummary).filter((agreement) => agreement.agreementId)
  };
};

const mapPartnerPaymentHistoryProductItem = (record: Record<string, unknown>): PartnerPaymentHistoryProductItem => ({
  itemId: pickString(record, ['item_id']),
  productId: pickString(record, ['product_id']),
  productName: pickString(record, ['product_name']),
  shortName: pickString(record, ['short_name']),
  brandId: pickString(record, ['brand_id']),
  brandName: pickString(record, ['brand_name']),
  quantity: pickNumber(record, ['quantity']),
  unitCost: pickNumber(record, ['unit_cost']),
  totalCost: pickNumber(record, ['total_cost']),
  imageUrl: pickString(record, ['image_url'])
});

const mapPartnerPaymentHistoryItem = (record: Record<string, unknown>): PartnerPaymentHistoryItem | null => {
  if (record.payment_type !== 'product' && record.payment_type !== 'cash') return null;

  const productsRecord = readRecordOrNull(record.products);
  const cashRecord = readRecordOrNull(record.cash);

  return {
    paymentId: pickString(record, ['payment_id']),
    paymentType: record.payment_type,
    amount: pickNumber(record, ['amount']),
    notes: pickString(record, ['notes']),
    occurredAt: pickDate(record, ['occurred_at']),
    createdAt: pickDate(record, ['created_at']),
    product: productsRecord
      ? {
          itemsCount: pickNumber(productsRecord, ['items_count']),
          items: (extractRecordList(productsRecord.items) ?? []).map(mapPartnerPaymentHistoryProductItem)
        }
      : null,
    cash: cashRecord
      ? {
          accountId: pickString(cashRecord, ['account_id']),
          description: pickString(cashRecord, ['description']),
          accountName: pickString(cashRecord, ['account_name']),
          accountType: pickString(cashRecord, ['account_type'])
        }
      : null
  };
};

export const getPartnerPaymentHistory = async (
  partnerId: string,
  agreementId: string
): Promise<PartnerPaymentHistoryItem[]> => {
  const response = await requestWithPartnerPaymentsMiddleware({
    endpoint: GET_PARTNER_PAYMENT_HISTORY_ENDPOINT,
    body: JSON.stringify({ p_partner_id: partnerId, p_agreement_id: agreementId })
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const record = readRecordOrNull(data);

  if (!response.ok || !record || record.success === false) {
    const reason = typeof record?.reason === 'string' ? record.reason : undefined;
    throw new PartnerPaymentApiError(
      reason || 'unexpected_error',
      reason ? mapPartnerPaymentErrorReason(reason) : getErrorMessage(data) || mapPartnerPaymentErrorReason()
    );
  }

  const payments = extractRecordList(record.payments) ?? [];

  return payments
    .map(mapPartnerPaymentHistoryItem)
    .filter((item): item is PartnerPaymentHistoryItem => item !== null);
};

// Mesmo padrão de createAthlete/updateAthlete em athletes.service.ts.
export const createPartnerProductPayment = async (
  payload: CreatePartnerProductPaymentPayload
): Promise<void> => {
  const response = await requestWithPartnerPaymentsMiddleware({
    endpoint: CREATE_PARTNER_PRODUCT_PAYMENT_ENDPOINT,
    body: JSON.stringify({
      p_agreement_id: payload.agreementId,
      p_partner_id: payload.partnerId,
      p_items: JSON.stringify(
        payload.items.map((item) => ({ product_id: Number(item.productId), quantity: item.quantity }))
      ),
      p_notes: payload.notes?.trim() ?? '',
      p_user_id: payload.userId ?? ''
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        reason?: string;
        payload?: Array<{ success?: boolean; reason?: string }>;
      }
    | null;

  const nestedPayload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || nestedPayload?.success === false;

  if (!response.ok || apiFailed) {
    const reason = nestedPayload?.reason || data?.reason;
    throw new PartnerPaymentApiError(reason || 'unexpected_error', mapPartnerPaymentErrorReason(reason));
  }
};

export const createPartnerCashPayment = async (payload: CreatePartnerCashPaymentPayload): Promise<void> => {
  const response = await requestWithPartnerPaymentsMiddleware({
    endpoint: CREATE_PARTNER_CASH_PAYMENT_ENDPOINT,
    body: JSON.stringify({
      p_agreement_id: payload.agreementId,
      p_partner_id: payload.partnerId,
      p_account_id: payload.accountId,
      p_amount: payload.amount.toFixed(2),
      p_notes: payload.notes?.trim() ?? '',
      p_user_id: payload.userId ?? ''
    })
  });

  const data = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        reason?: string;
        payload?: Array<{ success?: boolean; reason?: string }>;
      }
    | null;

  const nestedPayload = Array.isArray(data?.payload) ? data?.payload[0] : null;
  const apiFailed = data?.success === false || nestedPayload?.success === false;

  if (!response.ok || apiFailed) {
    const reason = nestedPayload?.reason || data?.reason;
    throw new PartnerPaymentApiError(reason || 'unexpected_error', mapPartnerPaymentErrorReason(reason));
  }
};
