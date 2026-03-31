import { Client, Seller, Supplier } from '@/types/domain';

export const sellers: Seller[] = [
  { id: 'seller-camila', name: 'Camila Souza' },
  { id: 'seller-igor', name: 'Igor Duarte' },
  { id: 'seller-ana', name: 'Ana Ribeiro' }
];

export const clients: Client[] = [
  {
    id: 'cli-001',
    name: 'Clínica Vitae',
    phone: '+55 11 3232-9090',
    city: 'São Paulo/SP',
    sellerId: 'seller-camila',
    status: 'ativo'
  },
  {
    id: 'cli-002',
    name: 'Hospital Santa Aurora',
    phone: '+55 21 4002-8922',
    city: 'Rio de Janeiro/RJ',
    sellerId: 'seller-igor',
    status: 'ativo'
  },
  {
    id: 'cli-003',
    name: 'Bio Prime Distribuidora',
    phone: '+55 31 3777-1212',
    city: 'Belo Horizonte/MG',
    sellerId: 'seller-ana',
    status: 'risky'
  }
];

export const suppliersMini: Supplier[] = [
  {
    id: 'sup-bioreach',
    name: 'Bioreach Labs',
    city: 'São Paulo',
    state: 'SP',
    contact: 'Ana Martins',
    phone: '+55 11 99999-2200'
  },
  {
    id: 'sup-nordic',
    name: 'Nordic Pharma',
    city: 'Curitiba',
    state: 'PR',
    contact: 'Ricardo Nogueira',
    phone: '+55 41 98888-3100'
  },
  {
    id: 'sup-zenith',
    name: 'Zenith Chemical',
    city: 'Campinas',
    state: 'SP',
    contact: 'Paula Castro',
    phone: '+55 19 97777-8800'
  }
];
