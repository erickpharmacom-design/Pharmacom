import { purchaseOrders, saleOrders } from '@/mocks/orders';
import { PurchaseOrder, SaleOrder } from '@/types/domain';
import { backendClientId, websiteBackendHost, getAccessToken, getErrorMessage, fetchWithAuth } from '@/lib/api';

const buildLabelPageUrl = (frente: string, verso: string): string => {
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Etiqueta</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: sans-serif; background: #0f172a; display: flex; flex-direction: column; height: 100vh; }
  .toolbar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: #1e293b; border-bottom: 1px solid #334155; flex-shrink: 0; }
  .toolbar button { padding: 6px 18px; background: #3b82f6; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; font-weight: 600; }
  .toolbar button:hover { background: #2563eb; }
  .toolbar span { font-size: 12px; color: #64748b; }
  .pages { display: grid; grid-template-columns: 1fr 1fr; flex: 1; gap: 1px; background: #334155; }
  .page-wrap { display: flex; flex-direction: column; background: #0f172a; }
  .page-label { padding: 5px 12px; font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; background: #1e293b; flex-shrink: 0; }
  iframe { width: 100%; flex: 1; border: none; }
  @media print { body { display: none; } }
</style>
</head>
<body>
<div class="toolbar">
  <button onclick="window.open('${frente}','_blank');window.open('${verso}','_blank')">Imprimir</button>
  <span>Clique em Imprimir para abrir cada página</span>
</div>
<div class="pages">
  <div class="page-wrap">
    <div class="page-label">Frente</div>
    <iframe src="${frente}"></iframe>
  </div>
  <div class="page-wrap">
    <div class="page-label">Verso</div>
    <iframe src="${verso}"></iframe>
  </div>
</div>
</body>
</html>`;
  const blob = new Blob([html], { type: 'text/html' });
  return URL.createObjectURL(blob);
};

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
  include_insurance: boolean;
  insurance_value: number;
  payment_type: string;
  payment_status: string;
  paid_at: string | null;
  order_tracking_code: string | null;
  order_tracking_status: string | null;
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

  return list.map((item: Record<string, unknown>) => ({
    sale_order_id: (item.sale_order_id ?? item.id) as number,
    created_at: item.created_at as string,
    client_id: item.client_id as number,
    client_name: (item.client_name ?? item.full_name) as string,
    client_phone: (item.client_phone ?? item.phone) as string,
    order_status: (item.order_status ?? item.status) as string,
    subtotal: item.subtotal as number,
    shipping_value: item.shipping_value as number,
    payment_fee_value: item.payment_fee_value as number,
    total_amount: item.total_amount as number,
    include_insurance: (item.include_insurance ?? false) as boolean,
    insurance_value: (item.insurance_value ?? 0) as number,
    payment_type: item.payment_type as string,
    payment_status: item.payment_status as string,
    paid_at: item.paid_at as string | null,
    order_tracking_code: item.order_tracking_code as string | null,
    order_tracking_status: (item.order_tracking_status ?? null) as string | null,
    label_printed_at: item.label_printed_at as string | null,
    items_count: item.items_count as number,
    products: (item.products ?? []) as SaleOrderRecord['products'],
  }));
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

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (typeof obj.frente === 'string' && typeof obj.verso === 'string') {
      return buildLabelPageUrl(obj.frente, obj.verso);
    }
    if (typeof obj.frente === 'string') return obj.frente;
    if (typeof obj.verso === 'string') return obj.verso;
  }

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
