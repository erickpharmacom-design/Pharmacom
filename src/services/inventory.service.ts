import { stockBalances, stockMovements } from '@/mocks/inventory';
import { StockBalance, StockMovement } from '@/types/domain';

export const getStockBalances = async (): Promise<StockBalance[]> => stockBalances;
export const getStockMovements = async (): Promise<StockMovement[]> => stockMovements;
