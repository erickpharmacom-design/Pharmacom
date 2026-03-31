import { purchaseOrders, saleOrders } from '@/mocks/orders';
import { PurchaseOrder, SaleOrder } from '@/types/domain';

export const getSaleOrders = async (): Promise<SaleOrder[]> => saleOrders;
export const getPurchaseOrders = async (): Promise<PurchaseOrder[]> => purchaseOrders;
