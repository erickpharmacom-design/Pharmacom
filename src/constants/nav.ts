import { LucideIcon, Box, Warehouse, Users, Building2, Tags } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { label: 'Estoque', path: '/inventory', icon: Warehouse },
  { label: 'Produtos', path: '/products', icon: Box },
  { label: 'Marcas', path: '/brands', icon: Tags },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2 },
  { label: 'Clientes', path: '/contacts/clients', icon: Users }
];
