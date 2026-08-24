import { LucideIcon, Box, Boxes, Users, Building2, Tags, Send, LayoutDashboard, Trophy } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  group?: string;
};

export const navItems: NavItem[] = [
  { label: 'Início', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Produtos', path: '/products', icon: Box, group: 'Administração' },
  { label: 'Estoque', path: '/inventory', icon: Boxes, group: 'Administração' },
  { label: 'Marcas', path: '/brands', icon: Tags, group: 'Administração' },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2, group: 'Administração' },
  { label: 'Atletas', path: '/athletes', icon: Trophy },
  { label: 'Clientes', path: '/contacts/clients', icon: Users },
  { label: 'Enviar Catálogo', path: '/catalog/send', icon: Send }
];
