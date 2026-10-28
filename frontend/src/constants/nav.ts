import { LucideIcon, Box, Boxes, Users, Building2, Tags, ShoppingBasket, LayoutDashboard, ReceiptText, Trophy, Truck } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  group?: string;
  /** Aparece direto na barra inferior do celular (o resto fica em "Mais"). */
  mobilePrimary?: boolean;
};

export const navItems: NavItem[] = [
  { label: 'Início', path: '/dashboard', icon: LayoutDashboard, group: 'Principal', mobilePrimary: true },
  { label: 'Pedidos', path: '/orders', icon: ReceiptText, group: 'Principal' },
  { label: 'Produtos', path: '/products', icon: Box, group: 'Operação', mobilePrimary: true },
  { label: 'Estoque', path: '/inventory', icon: Boxes, group: 'Operação', mobilePrimary: true },
  { label: 'Marcas', path: '/brands', icon: Tags, group: 'Operação' },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2, group: 'Operação' },
  { label: 'Envios', path: '/shipping', icon: Truck, group: 'Operação' },
  { label: 'Clientes', path: '/contacts/clients', icon: Users, group: 'Pessoas', mobilePrimary: true },
  { label: 'Parceiros', path: '/athletes', icon: Trophy, group: 'Pessoas' },
  { label: 'Enviar catálogo', path: '/catalog/send', icon: ShoppingBasket, group: 'Vendas' }
];
