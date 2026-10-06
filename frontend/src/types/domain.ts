export type OrderStatus =
  | 'draft'
  | 'orcamento'
  | 'confirmado'
  | 'pago'
  | 'em_transito'
  | 'finalizado'
  | 'cancelado';

export type InventoryMovementTypeId = 1 | 2 | 3 | 4 | 5 | 6;
export type InventoryMovementType =
  | 'purchase'
  | 'sale'
  | 'purchase_new'
  | 'adjustment_in'
  | 'adjustment_out'
  | 'partner_payment';
export type InventoryMovementOperation = 'in' | 'out';

export interface Product {
  id: string;
  name: string;
  code: string;
  description?: string;
  brand?: string;
  brandId?: string;
  barcode?: string;
  productType?: string;
  unitType?: string;
  isService?: boolean;
  groupId: string;
  groupName?: string;
  supplierId: string;
  costPrice?: number;
  price: number;
  /** Margem sobre a venda como razão de 0 a 1. */
  margin: number;
  stock: number;
  minimumStock?: number;
  notes?: string;
  imageUrl?: string;
  status: 'ativo' | 'inativo';
  replenishmentIntervalDays?: number | null;
  replenishmentCadenceLabel?: string | null;
  replenishmentReminderLeadDays?: number | null;
  replenishmentIsRecurring?: boolean | null;
  replenishmentNotes?: string | null;
}

export interface ProductGroup {
  id: string;
  name: string;
  description?: string;
}

export interface Supplier {
  id: string;
  name: string;
  city: string;
  state: string;
  contact: string;
  phone: string;
  contactTypeId?: number;
  companyName?: string;
  tradeName?: string;
  document?: string;
  email?: string;
  contactName?: string;
  contactSource?: string;
  notes?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  zipCode?: string;
  complement?: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Client {
  id: string;
  name: string;
  cpf?: string;
  phone: string;
  city: string;
  sellerId: string;
  sellerName?: string;
  isActive: boolean;
}

export interface Seller {
  id: string;
  name: string;
  userId?: string;
  phone?: string;
  isActive?: boolean;
}

export interface ClientDetails {
  id: string;
  contactTypeId: number;
  contactTypeName: string;
  sellerId: string;
  sellerName: string;
  fullName: string;
  cpf: string;
  birthDate: string;
  email: string;
  phone: string;
  contactSource: string;
  notes: string;
  mainStreet: string;
  mainNumber: string;
  mainNeighborhood: string;
  mainCity: string;
  mainState: string;
  mainZipCode: string;
  mainComplement: string;
  deliveryStreet: string;
  deliveryNumber: string;
  deliveryNeighborhood: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryZipCode: string;
  deliveryComplement: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StockBalance {
  productId: string;
  quantity: number;
  minThreshold: number;
  warehouse: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  productCode?: string;
  productName?: string;
  userId?: string;
  userName?: string;
  movementTypeId: InventoryMovementTypeId;
  type: InventoryMovementType;
  movementTypeName?: string;
  operation: InventoryMovementOperation;
  quantity: number;
  unitCost: number;
  referenceType?: string;
  referenceId?: number;
  createdAt: string;
  note?: string;
}

export interface PurchaseOrderItem {
  productId: string;
  quantity: number;
  unitCost: number;
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  status: 'draft' | 'confirmado' | 'recebido' | 'cancelado';
  total: number;
  expectedAt: string;
  createdAt: string;
  items: PurchaseOrderItem[];
}

export interface SaleOrderItem {
  productId: string;
  quantity: number;
  unitPrice: number;
  /** Margem sobre a venda como razão de 0 a 1. */
  margin: number;
}

export interface SaleOrderTracking {
  status: OrderStatus;
  timestamp: string;
  location?: string;
  note?: string;
}

export interface SaleOrder {
  id: string;
  clientId: string;
  status: OrderStatus;
  total: number;
  /** Margem sobre a venda como razão de 0 a 1. */
  margin: number;
  createdAt: string;
  items: SaleOrderItem[];
  tracking: SaleOrderTracking[];
}
