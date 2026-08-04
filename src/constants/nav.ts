import { LucideIcon, Box, Boxes, Users, Building2, Tags, Send, LayoutDashboard } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { label: 'Início', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Produtos', path: '/products', icon: Box },
  { label: 'Estoque', path: '/inventory', icon: Boxes },
  { label: 'Marcas', path: '/brands', icon: Tags },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2 },
  { label: 'Clientes', path: '/contacts/clients', icon: Users },
  { label: 'Enviar Catálogo', path: '/catalog/send', icon: Send }
];
