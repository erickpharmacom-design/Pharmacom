import { LucideIcon, LayoutDashboard, Box, Warehouse, ShoppingCart, Truck, Users, Building2, Settings } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Produtos', path: '/products', icon: Box },
  { label: 'Estoque', path: '/inventory', icon: Warehouse },
  { label: 'Pedidos de Venda', path: '/orders/sales', icon: ShoppingCart },
  { label: 'Pedidos de Compra', path: '/orders/purchases', icon: Truck },
  { label: 'Clientes', path: '/contacts/clients', icon: Users },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2 },
  { label: 'Configurações', path: '/settings', icon: Settings }
];
