import { StockBalance, StockMovement } from '@/types/domain';

export const stockBalances: StockBalance[] = [
  { productId: 'prd-001', quantity: 42, minThreshold: 20, warehouse: 'Central SP' },
  { productId: 'prd-002', quantity: 260, minThreshold: 80, warehouse: 'Central SP' },
  { productId: 'prd-003', quantity: 520, minThreshold: 150, warehouse: 'Sul PR' },
  { productId: 'prd-004', quantity: 15, minThreshold: 25, warehouse: 'Central SP' },
  { productId: 'prd-005', quantity: 90, minThreshold: 40, warehouse: 'Interior SP' }
];

export const stockMovements: StockMovement[] = [
  {
    id: 'mov-001',
    productId: 'prd-001',
    type: 'saida',
    quantity: 8,
    unitCost: 820,
    createdAt: '2026-03-30T10:15:00Z',
    note: 'Pedido de venda #SO-1099'
  },
  {
    id: 'mov-002',
    productId: 'prd-002',
    type: 'entrada',
    quantity: 120,
    unitCost: 140,
    createdAt: '2026-03-29T16:40:00Z',
    note: 'Reposição Nordic Pharma'
  },
  {
    id: 'mov-003',
    productId: 'prd-004',
    type: 'ajuste',
    quantity: -5,
    unitCost: 760,
    createdAt: '2026-03-28T09:05:00Z',
    note: 'Ajuste após contagem cega'
  },
  {
    id: 'mov-004',
    productId: 'prd-003',
    type: 'saida',
    quantity: 60,
    unitCost: 44,
    createdAt: '2026-03-30T12:25:00Z',
    note: 'Pedido de venda #SO-1104'
  },
  {
    id: 'mov-005',
    productId: 'prd-005',
    type: 'entrada',
    quantity: 50,
    unitCost: 98,
    createdAt: '2026-03-27T18:12:00Z',
    note: 'Compra Zenit Chemical'
  }
];
