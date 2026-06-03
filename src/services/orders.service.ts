import { purchaseOrders, saleOrders } from '@/mocks/orders';
import { PurchaseOrder, SaleOrder } from '@/types/domain';
import { backendClientId, websiteBackendHost, getAccessToken, getErrorMessage, fetchWithAuth } from '@/lib/api';

export const getSaleOrders = async (): Promise<SaleOrder[]> => saleOrders;
export const getPurchaseOrders = async (): Promise<PurchaseOrder[]> => purchaseOrders;

export interface SaleOrderProduct {
  name: string;
  brand: string;
  price: number;
  quantity: number;
  subtotal: number;
  image_url: string;
  product_id: number;
}

export interface SaleOrderRecord {
  sale_order_id: number;
  created_at: string;
  client_id: number;
  client_name: string;
  client_phone: string;
  order_status: string;
  subtotal: number;
  shipping_value: number;
  payment_fee_value: number;
  total_amount: number;
  payment_type: string;
  payment_status: string;
  paid_at: string | null;
  order_tracking_code: string | null;
  label_printed_at: string | null;
  items_count: number;
  products: SaleOrderProduct[];
}

export const getSalesOrders = async ({
  startDate,
  endDate,
  search
}: {
  startDate: string;
  endDate: string;
  search?: string;
}): Promise<SaleOrderRecord[]> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const body: Record<string, unknown> = { start_date: startDate, end_date: endDate };
  if (search?.trim()) body.search = search.trim();

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/get_sales`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const data = (await response.json().catch(() => null)) as unknown;
  const list = Array.isArray(data) ? data : null;

  if (!response.ok || !list) {
    throw new Error(getErrorMessage(data) || 'Falha ao buscar pedidos.');
  }

  return list as SaleOrderRecord[];
};

export const getLabelUrl = async (saleOrderId: number): Promise<string> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/get_label`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sale_order_id: saleOrderId }),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao buscar etiqueta.');

  const url = Array.isArray(data) ? data[0] : (data as Record<string, unknown>)?.url;
  if (typeof url !== 'string') throw new Error('URL da etiqueta não encontrada.');
  return url;
};

export const toggleLabelPrinted = async (saleOrderId: number): Promise<string | null> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/orders/toggle_label_printed`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sale_order_id: saleOrderId }),
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao atualizar status de impressão.');

  const result = data as Record<string, unknown>;
  return typeof result.label_printed_at === 'string' ? result.label_printed_at : null;
};
