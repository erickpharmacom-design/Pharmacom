import { Client, Seller } from '@/types/domain';

export const sellers: Seller[] = [
  {
    id: 'sel-001',
    name: 'Marina Lopes'
  },
  {
    id: 'sel-002',
    name: 'Bruno Azevedo'
  },
  {
    id: 'sel-003',
    name: 'Camila Rocha'
  }
];

export const clients: Client[] = [
  {
    id: 'cli-001',
    name: 'Hospital São Lucas',
    phone: '+55 11 4002-1001',
    city: 'São Paulo/SP',
    sellerId: 'sel-001',
    sellerName: 'Marina Lopes',
    isActive: true
  },
  {
    id: 'cli-002',
    name: 'Clínica Oncovita',
    phone: '+55 21 4002-2002',
    city: 'Rio de Janeiro/RJ',
    sellerId: 'sel-002',
    sellerName: 'Bruno Azevedo',
    isActive: true
  },
  {
    id: 'cli-003',
    name: 'Rede Dermacenter',
    phone: '+55 31 4002-3003',
    city: 'Belo Horizonte/MG',
    sellerId: 'sel-003',
    sellerName: 'Camila Rocha',
    isActive: true
  }
];
