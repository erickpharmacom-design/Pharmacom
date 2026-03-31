import { products, productGroups, suppliers } from '@/mocks/products';
import { Product, ProductGroup, Supplier } from '@/types/domain';

export const getProducts = async (): Promise<Product[]> => products;
export const getProductGroups = async (): Promise<ProductGroup[]> => productGroups;
export const getSuppliers = async (): Promise<Supplier[]> => suppliers;
