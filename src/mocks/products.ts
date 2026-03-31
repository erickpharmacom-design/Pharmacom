import { Product, ProductGroup, Supplier } from '@/types/domain';

export const productGroups: ProductGroup[] = [
  { id: 'grp-analgesicos', name: 'Analgésicos', description: 'Linha de controle de dor' },
  { id: 'grp-onco', name: 'Oncologia', description: 'Medicamentos de alta complexidade' },
  { id: 'grp-derm', name: 'Dermocosméticos', description: 'Cuidados tópicos premium' }
];

export const suppliers: Supplier[] = [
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

export const products: Product[] = [
  {
    id: 'prd-001',
    name: 'NeoCline IV 500mg',
    code: 'NC500-IV',
    groupId: 'grp-onco',
    supplierId: 'sup-bioreach',
    price: 1180.9,
    margin: 0.32,
    stock: 42,
    status: 'ativo'
  },
  {
    id: 'prd-002',
    name: 'Dermalux Serum 30ml',
    code: 'DX-30',
    groupId: 'grp-derm',
    supplierId: 'sup-zenith',
    price: 210.5,
    margin: 0.45,
    stock: 260,
    status: 'ativo'
  },
  {
    id: 'prd-003',
    name: 'AlgiControl XR 75mg',
    code: 'ALG-75',
    groupId: 'grp-analgesicos',
    supplierId: 'sup-nordic',
    price: 64.9,
    margin: 0.28,
    stock: 520,
    status: 'ativo'
  },
  {
    id: 'prd-004',
    name: 'NeoCline IV 250mg',
    code: 'NC250-IV',
    groupId: 'grp-onco',
    supplierId: 'sup-bioreach',
    price: 780.0,
    margin: 0.30,
    stock: 15,
    status: 'ativo'
  },
  {
    id: 'prd-005',
    name: 'Dermalux Cleanser 120ml',
    code: 'DX-CL120',
    groupId: 'grp-derm',
    supplierId: 'sup-zenith',
    price: 132.0,
    margin: 0.38,
    stock: 90,
    status: 'ativo'
  },
  {
    id: 'prd-006',
    name: 'AlgiControl XR 25mg',
    code: 'ALG-25',
    groupId: 'grp-analgesicos',
    supplierId: 'sup-nordic',
    price: 38.5,
    margin: 0.24,
    stock: 0,
    status: 'inativo'
  }
];
