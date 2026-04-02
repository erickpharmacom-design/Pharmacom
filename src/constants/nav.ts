import {
  LucideIcon,
  LayoutDashboard,
  Box,
  Warehouse,
  ShoppingCart,
  Truck,
  Users,
  Building2
} from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
};

export const navItems: NavItem[] = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Estoque', path: '/inventory', icon: Warehouse },
  { label: 'Produtos', path: '/products', icon: Box },
  { label: 'Pedidos de Compra', path: '/orders/purchases', icon: Truck },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2 },
  { label: 'Pedidos de Venda', path: '/orders/sales', icon: ShoppingCart },
  { label: 'Clientes', path: '/contacts/clients', icon: Users }
];
