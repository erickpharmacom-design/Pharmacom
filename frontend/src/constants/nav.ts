import { LucideIcon, Box, Boxes, Users, Building2, Tags, ShoppingBasket, LayoutDashboard, Trophy, Truck } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  group?: string;
};

export const navItems: NavItem[] = [
  { label: 'Início', path: '/dashboard', icon: LayoutDashboard, group: 'Principal' },
  { label: 'Produtos', path: '/products', icon: Box, group: 'Operação' },
  { label: 'Estoque', path: '/inventory', icon: Boxes, group: 'Operação' },
  { label: 'Marcas', path: '/brands', icon: Tags, group: 'Operação' },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2, group: 'Operação' },
  { label: 'Envios', path: '/shipping', icon: Truck, group: 'Operação' },
  { label: 'Clientes', path: '/contacts/clients', icon: Users, group: 'Pessoas' },
  { label: 'Parceiros', path: '/athletes', icon: Trophy, group: 'Pessoas' },
  { label: 'Enviar Catálogo', path: '/catalog/send', icon: ShoppingBasket, group: 'Vendas' }
];
