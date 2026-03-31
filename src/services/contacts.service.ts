import { clients, sellers, suppliersMini } from '@/mocks/contacts';
import { Client, Seller, Supplier } from '@/types/domain';

export const getClients = async (): Promise<Client[]> => clients;
export const getSellers = async (): Promise<Seller[]> => sellers;
export const getSuppliersMini = async (): Promise<Supplier[]> => suppliersMini;
