import { financePost as post } from './finance-accounts.service';
import type { FeeRow, ReceivableStatus, SaleAccountOption } from '@/pages/finance/salePayment';

export interface Receivable {
  id: number;
  saleOrderId: number;
  clientName: string | null;
  clientPhone: string | null;
  sellerName: string | null;
  saleDate: string;
  amount: number;
  received: number;
  openAmount: number;
  lastReceivedOn: string | null;
  dueDate: string;
  origin: 'sale' | 'marked';
  settledOn: string | null;
  createdByEmail: string | null;
  status: ReceivableStatus;
  daysLate: number;
}

export interface ReceivableReceipt {
  transactionId: number;
  date: string;
  amount: number;
  accountName: string;
  userEmail: string | null;
}

export interface ManualSaleLookup {
  saleOrderId: number;
  clientName: string | null;
  saleDate: string;
  total: number;
  paymentMethod: string | null;
  clientPhone: string | null;
  products: string | null;
  blocker: string | null;
}

export interface FiadoAlertItem {
  saleOrderId: number;
  clientName: string | null;
  clientPhone: string | null;
  saleDate: string;
  dueDate: string;
  openAmount: number;
}

const n = (value: unknown) => Number(value ?? 0) || 0;
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));

const toAccount = (row: Record<string, unknown>): SaleAccountOption & { isActive: boolean } => ({
  id: n(row.id),
  name: String(row.name ?? ''),
  isCentral: row.is_central === true,
  isActive: row.is_active !== false,
  openingDate: String(row.opening_date ?? '')
});

export const getReceivables = async (settledSince?: string) => {
  const data = await post('/finance/list_receivables', settledSince ? { settled_since: settledSince } : {}, 'Falha ao carregar o fiado.');
  return {
    today: String(data?.today ?? ''),
    accounts: rows(data?.accounts).map(toAccount),
    receivables: rows(data?.receivables).map(
      (row): Receivable => ({
        id: n(row.id),
        saleOrderId: n(row.sale_order_id),
        clientName: textOrNull(row.client_name),
        clientPhone: textOrNull(row.client_phone),
        sellerName: textOrNull(row.seller_name),
        saleDate: String(row.sale_date ?? ''),
        amount: n(row.amount),
        received: n(row.received),
        openAmount: n(row.open_amount),
        lastReceivedOn: textOrNull(row.last_received_on),
        dueDate: String(row.due_date ?? ''),
        origin: row.origin === 'marked' ? 'marked' : 'sale',
        settledOn: textOrNull(row.settled_on),
        createdByEmail: textOrNull(row.created_by_email),
        status: (String(row.status ?? 'open') as ReceivableStatus),
        daysLate: n(row.days_late)
      })
    )
  };
};

export const getReceipts = async (receivableId: number) => {
  const data = await post('/finance/get_receivable_receipts', { id: receivableId }, 'Falha ao carregar os recebimentos.');
  return rows(data?.receipts).map(
    (row): ReceivableReceipt => ({
      transactionId: n(row.transaction_id),
      date: String(row.date ?? ''),
      amount: n(row.amount),
      accountName: String(row.account_name ?? ''),
      userEmail: textOrNull(row.user_email)
    })
  );
};

/** Devolve true quando o recebimento quitou o fiado. */
export const receiveReceivable = async (input: { receivableId: number; accountId: number; amount: number; date: string }) => {
  const data = await post(
    '/finance/receive_receivable',
    { receivable_id: input.receivableId, account_id: input.accountId, amount: input.amount, date: input.date },
    'Falha ao registrar o recebimento.'
  );
  return data?.settled === true;
};

export const undoReceipt = async (transactionId: number) => {
  await post('/finance/undo_receivable_receipt', { transaction_id: transactionId }, 'Falha ao desfazer o recebimento.');
};

const toSaleLookup = (sale: Record<string, unknown>): ManualSaleLookup => ({
  saleOrderId: n(sale.sale_order_id),
  clientName: textOrNull(sale.client_name),
  saleDate: String(sale.sale_date ?? ''),
  total: n(sale.total),
  paymentMethod: textOrNull(sale.payment_method),
  clientPhone: textOrNull(sale.client_phone),
  products: textOrNull(sale.products),
  blocker: textOrNull(sale.blocker)
});

export const findManualSale = async (saleOrderId: number): Promise<ManualSaleLookup> => {
  const data = await post('/finance/find_manual_sale', { sale_order_id: saleOrderId }, 'Venda não encontrada.');
  return toSaleLookup((data?.sale ?? {}) as Record<string, unknown>);
};

/** Vendas manuais por nome do cliente, telefone, produto ou número da venda. */
export const searchManualSales = async (term: string): Promise<ManualSaleLookup[]> => {
  const data = await post('/finance/search_manual_sales', { q: term }, 'Falha ao buscar vendas.');
  return rows(data?.sales).map(toSaleLookup);
};

export const markSaleAsFiado = async (saleOrderId: number, dueDate: string) => {
  await post('/finance/mark_sale_fiado', { sale_order_id: saleOrderId, due_date: dueDate }, 'Falha ao marcar como fiado.');
};

const toAlert = (row: Record<string, unknown>): FiadoAlertItem => ({
  saleOrderId: n(row.sale_order_id),
  clientName: textOrNull(row.client_name),
  clientPhone: textOrNull(row.client_phone),
  saleDate: String(row.sale_date ?? ''),
  dueDate: String(row.due_date ?? ''),
  openAmount: n(row.open_amount)
});

export const getReceivableAlerts = async () => {
  const data = await post('/finance/get_receivable_alerts', {}, 'Falha ao carregar o fiado.');
  return { dueToday: rows(data?.due_today).map(toAlert), overdue: rows(data?.overdue).map(toAlert) };
};

const toFee = (row: Record<string, unknown>): FeeRow => ({
  accountId: n(row.account_id),
  method: row.method === 'pix' ? 'pix' : 'credit_card',
  installments: n(row.installments),
  feePct: n(row.fee_pct)
});

export const getSalePaymentOptions = async () => {
  const data = await post('/finance/get_sale_payment_options', {}, 'Falha ao carregar as formas de pagamento.');
  return { today: String(data?.today ?? ''), accounts: rows(data?.accounts).map(toAccount), fees: rows(data?.fees).map(toFee) };
};

export const savePaymentFees = async (accountId: number, method: 'pix' | 'credit_card', items: Array<{ installments: number; feePct: number | null }>) => {
  await post(
    '/finance/save_payment_fees',
    { account_id: accountId, method, rows: items.map((item) => ({ installments: item.installments, fee_pct: item.feePct })) },
    'Falha ao salvar as taxas.'
  );
};
