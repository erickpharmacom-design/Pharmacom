// Monta a planilha de vendas a partir dos pedidos já carregados na tela de Pedidos.
// Sem dados pessoais do cliente: no máximo o nome. Lógica pura (sem imports de runtime),
// testada em tests/salesExport.test.mjs; o modal só escolhe colunas e gera o arquivo.

export type ExportMode = 'order' | 'item';
export type ColumnKind = 'id' | 'text' | 'money' | 'int' | 'datetime';
export type ColumnGroup = 'Pedido' | 'Cliente e vendedor' | 'Valores' | 'Pagamento' | 'Envio' | 'Produtos';

export interface ExportProduct {
  name: string;
  brand: string;
  price: number;
  quantity: number;
  subtotal: number;
}

export interface ExportOrder {
  sale_order_id: number;
  created_at: string;
  client_name: string;
  seller_name: string | null;
  order_status: string;
  subtotal: number;
  discount: number;
  shipping_value: number;
  insurance_value: number;
  payment_fee_value: number;
  total_amount: number;
  payment_type: string;
  payment_status: string;
  paid_at: string | null;
  order_tracking_code: string | null;
  order_tracking_status: string | null;
  label_printed_at: string | null;
  products: ExportProduct[];
}

/** Textos das situações (vêm da tela, que já tem os rótulos de rastreio). */
export interface ExportLabels {
  tracking: (status: string | null) => string;
}

export type CellValue = string | number | Date | null;

interface ColumnDef {
  key: string;
  group: ColumnGroup;
  label: string;
  kind: ColumnKind;
  /** Em qual formato de linha a coluna existe. */
  modes: ExportMode[];
  /** Largura na planilha (em caracteres). */
  width: number;
  /** Fica fora da linha de totais (somar preço unitário não faz sentido). */
  noTotal?: boolean;
  value: (order: ExportOrder, product: ExportProduct | null, labels: ExportLabels) => CellValue;
}

const ORDER_STATUS: Record<string, string> = {
  paid: 'Pago',
  pago: 'Pago',
  confirmado: 'Confirmado',
  em_transito: 'Em trânsito',
  fulfilled: 'Finalizado',
  finalizado: 'Finalizado',
  pending: 'Pendente',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
  cancelado: 'Cancelado'
};
const PAYMENT_TYPE: Record<string, string> = { pix: 'PIX', credit_card: 'Cartão', cash: 'Dinheiro', fiado: 'Fiado', boleto: 'Boleto' };
const PAYMENT_STATUS: Record<string, string> = {
  paid: 'Pago',
  pending: 'Pendente',
  refunded: 'Estornado',
  chargeback: 'Contestado',
  cancelled: 'Cancelado',
  canceled: 'Cancelado'
};

const label = (map: Record<string, string>, raw: string | null | undefined) => (raw ? map[raw] ?? raw : '');
// O Excel não tem fuso: grava o horário local (de quem exporta) como se fosse UTC, senão
// 11:30 em Brasília apareceria como 14:30 na planilha.
const toDate = (iso: string | null | undefined) => {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
};
const units = (order: ExportOrder) => order.products.reduce((sum, product) => sum + (Number(product.quantity) || 0), 0);

const BOTH: ExportMode[] = ['order', 'item'];

export const EXPORT_COLUMNS: ColumnDef[] = [
  { key: 'order_id', group: 'Pedido', label: 'Pedido', kind: 'id', modes: BOTH, width: 9, value: (o) => o.sale_order_id },
  { key: 'created_at', group: 'Pedido', label: 'Data do pedido', kind: 'datetime', modes: BOTH, width: 17, value: (o) => toDate(o.created_at) },
  { key: 'order_status', group: 'Pedido', label: 'Status do pedido', kind: 'text', modes: BOTH, width: 15, value: (o) => label(ORDER_STATUS, o.order_status) },

  { key: 'client_name', group: 'Cliente e vendedor', label: 'Cliente', kind: 'text', modes: BOTH, width: 28, value: (o) => o.client_name ?? '' },
  { key: 'seller_name', group: 'Cliente e vendedor', label: 'Vendedor', kind: 'text', modes: BOTH, width: 20, value: (o) => o.seller_name ?? '' },

  // Valores do pedido: só uma linha por pedido (repetir em cada produto somaria em dobro).
  { key: 'subtotal', group: 'Valores', label: 'Produtos (R$)', kind: 'money', modes: ['order'], width: 14, value: (o) => o.subtotal },
  { key: 'discount', group: 'Valores', label: 'Desconto (R$)', kind: 'money', modes: ['order'], width: 14, value: (o) => o.discount },
  { key: 'shipping', group: 'Valores', label: 'Frete (R$)', kind: 'money', modes: ['order'], width: 12, value: (o) => o.shipping_value },
  { key: 'insurance', group: 'Valores', label: 'Seguro (R$)', kind: 'money', modes: ['order'], width: 12, value: (o) => o.insurance_value },
  { key: 'payment_fee', group: 'Valores', label: 'Taxa de pagamento (R$)', kind: 'money', modes: ['order'], width: 14, value: (o) => o.payment_fee_value },
  { key: 'total', group: 'Valores', label: 'Total pago (R$)', kind: 'money', modes: ['order'], width: 15, value: (o) => o.total_amount },

  { key: 'payment_type', group: 'Pagamento', label: 'Forma de pagamento', kind: 'text', modes: BOTH, width: 13, value: (o) => label(PAYMENT_TYPE, o.payment_type) },
  { key: 'payment_status', group: 'Pagamento', label: 'Situação do pagamento', kind: 'text', modes: BOTH, width: 13, value: (o) => label(PAYMENT_STATUS, o.payment_status) },
  { key: 'paid_at', group: 'Pagamento', label: 'Pago em', kind: 'datetime', modes: BOTH, width: 17, value: (o) => toDate(o.paid_at) },

  { key: 'tracking_code', group: 'Envio', label: 'Código de rastreio', kind: 'text', modes: BOTH, width: 18, value: (o) => o.order_tracking_code ?? '' },
  { key: 'tracking_status', group: 'Envio', label: 'Situação do envio', kind: 'text', modes: BOTH, width: 18, value: (o, _p, labels) => (o.order_tracking_status ? labels.tracking(o.order_tracking_status) : '') },
  { key: 'label_printed', group: 'Envio', label: 'Etiqueta impressa', kind: 'text', modes: BOTH, width: 10, value: (o) => (o.label_printed_at ? 'Sim' : 'Não') },

  // Uma linha por pedido: resumo dos produtos.
  {
    key: 'products_summary',
    group: 'Produtos',
    label: 'Produtos',
    kind: 'text',
    modes: ['order'],
    width: 48,
    value: (o) => o.products.map((product) => `${product.quantity}× ${product.name}`).join('; ')
  },
  { key: 'units', group: 'Produtos', label: 'Unidades', kind: 'int', modes: ['order'], width: 10, value: (o) => units(o) },
  // Uma linha por produto.
  { key: 'product_name', group: 'Produtos', label: 'Produto', kind: 'text', modes: ['item'], width: 36, value: (_o, p) => p?.name ?? '' },
  { key: 'product_brand', group: 'Produtos', label: 'Marca', kind: 'text', modes: ['item'], width: 16, value: (_o, p) => p?.brand ?? '' },
  { key: 'product_quantity', group: 'Produtos', label: 'Quantidade', kind: 'int', modes: ['item'], width: 11, value: (_o, p) => (p ? Number(p.quantity) || 0 : null) },
  { key: 'product_price', group: 'Produtos', label: 'Preço unitário (R$)', kind: 'money', modes: ['item'], width: 15, noTotal: true, value: (_o, p) => (p ? Number(p.price) || 0 : null) },
  {
    key: 'product_subtotal',
    group: 'Produtos',
    label: 'Subtotal do produto (R$)',
    kind: 'money',
    modes: ['item'],
    width: 16,
    value: (_o, p) => (p ? Number(p.subtotal) || (Number(p.price) || 0) * (Number(p.quantity) || 0) : null)
  }
];

export const EXPORT_GROUPS: ColumnGroup[] = ['Pedido', 'Cliente e vendedor', 'Valores', 'Pagamento', 'Envio', 'Produtos'];

export const columnsForMode = (mode: ExportMode) => EXPORT_COLUMNS.filter((column) => column.modes.includes(mode));

/** Colunas marcadas da primeira vez (o resto a pessoa liga se quiser). */
export const DEFAULT_COLUMNS = [
  'order_id', 'created_at', 'order_status', 'client_name', 'seller_name',
  'subtotal', 'discount', 'shipping', 'total', 'payment_type', 'paid_at',
  'products_summary', 'units', 'product_name', 'product_brand', 'product_quantity', 'product_price', 'product_subtotal'
];

export interface SalesSheet {
  columns: { key: string; label: string; kind: ColumnKind; width: number }[];
  rows: CellValue[][];
  /** Somas das colunas de valor e quantidade (null nas outras). */
  totals: CellValue[];
}

/** Linhas da planilha, na ordem da tela, só com as colunas escolhidas (na ordem do catálogo). */
export const buildSalesSheet = (
  orders: ExportOrder[],
  mode: ExportMode,
  selectedKeys: string[],
  labels: ExportLabels
): SalesSheet => {
  const selected = new Set(selectedKeys);
  const columns = columnsForMode(mode).filter((column) => selected.has(column.key));

  const rows: CellValue[][] = [];
  for (const order of orders) {
    if (mode === 'order') {
      rows.push(columns.map((column) => column.value(order, null, labels)));
    } else {
      // Pedido sem produtos ainda aparece (com as colunas de produto vazias).
      const products = order.products.length ? order.products : [null];
      for (const product of products) rows.push(columns.map((column) => column.value(order, product, labels)));
    }
  }

  const totals = columns.map((column, index) => {
    if ((column.kind !== 'money' && column.kind !== 'int') || column.noTotal) return index === 0 ? 'Total' : null;
    const sum = rows.reduce((acc, row) => acc + (typeof row[index] === 'number' ? (row[index] as number) : 0), 0);
    return column.kind === 'money' ? Math.round(sum * 100) / 100 : sum;
  });

  return {
    columns: columns.map(({ key, label: text, kind, width }) => ({ key, label: text, kind, width })),
    rows,
    totals
  };
};

export const exportFileName = (startDate: string, endDate: string, mode: ExportMode) =>
  `vendas_${mode === 'item' ? 'por-produto' : 'por-pedido'}_${startDate === endDate ? startDate : `${startDate}_a_${endDate}`}.xlsx`;
