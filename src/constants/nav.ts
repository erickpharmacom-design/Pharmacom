import { LucideIcon, Box, Users, Building2, Tags } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { label: 'Produtos', path: '/products', icon: Box },
  { label: 'Marcas', path: '/brands', icon: Tags },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2 },
  { label: 'Clientes', path: '/contacts/clients', icon: Users }
];
