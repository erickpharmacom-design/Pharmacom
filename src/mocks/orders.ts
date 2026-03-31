import { PurchaseOrder, SaleOrder } from '@/types/domain';

export const saleOrders: SaleOrder[] = [
  {
    id: 'SO-1104',
    clientId: 'cli-001',
    status: 'confirmado',
    total: 48200,
    margin: 0.34,
    createdAt: '2026-03-30T12:20:00Z',
    items: [
      { productId: 'prd-001', quantity: 8, unitPrice: 1250, margin: 0.3 },
      { productId: 'prd-002', quantity: 40, unitPrice: 228, margin: 0.42 }
    ],
    tracking: [
      { status: 'confirmado', timestamp: '2026-03-30T12:20:00Z', note: 'Pagamento aprovado' },
      { status: 'em_transito', timestamp: '2026-03-30T14:05:00Z', location: 'Hub SP' }
    ]
  },
  {
    id: 'SO-1101',
    clientId: 'cli-003',
    status: 'pago',
    total: 18650,
    margin: 0.29,
    createdAt: '2026-03-29T17:10:00Z',
    items: [
      { productId: 'prd-003', quantity: 120, unitPrice: 78, margin: 0.25 }
    ],
    tracking: [
      { status: 'orcamento', timestamp: '2026-03-29T14:00:00Z' },
      { status: 'confirmado', timestamp: '2026-03-29T15:10:00Z' },
      { status: 'pago', timestamp: '2026-03-29T17:10:00Z' }
    ]
  },
  {
    id: 'SO-1099',
    clientId: 'cli-002',
    status: 'em_transito',
    total: 22400,
    margin: 0.33,
    createdAt: '2026-03-28T09:45:00Z',
    items: [
      { productId: 'prd-001', quantity: 6, unitPrice: 1280, margin: 0.32 },
      { productId: 'prd-004', quantity: 10, unitPrice: 820, margin: 0.28 }
    ],
    tracking: [
      { status: 'confirmado', timestamp: '2026-03-28T10:00:00Z' },
      { status: 'em_transito', timestamp: '2026-03-28T11:30:00Z', location: 'Malha aérea' }
    ]
  }
];

export const purchaseOrders: PurchaseOrder[] = [
  {
    id: 'PO-2045',
    supplierId: 'sup-bioreach',
    status: 'confirmado',
    total: 88000,
    expectedAt: '2026-04-04T00:00:00Z',
    createdAt: '2026-03-28T13:20:00Z',
    items: [
      { productId: 'prd-001', quantity: 60, unitCost: 810 },
      { productId: 'prd-004', quantity: 70, unitCost: 620 }
    ]
  },
  {
    id: 'PO-2046',
    supplierId: 'sup-zenith',
    status: 'recebido',
    total: 31200,
    expectedAt: '2026-03-29T00:00:00Z',
    createdAt: '2026-03-26T09:10:00Z',
    items: [
      { productId: 'prd-002', quantity: 120, unitCost: 138 },
      { productId: 'prd-005', quantity: 80, unitCost: 92 }
    ]
  },
  {
    id: 'PO-2047',
    supplierId: 'sup-nordic',
    status: 'draft',
    total: 21000,
    expectedAt: '2026-04-07T00:00:00Z',
    createdAt: '2026-03-30T15:40:00Z',
    items: [
      { productId: 'prd-003', quantity: 300, unitCost: 41 }
    ]
  }
];
