import { LucideIcon, ShoppingCart, Wallet, FileDown, Landmark, Receipt, ListChecks, PiggyBank, HandCoins, Box, Boxes, Users, Building2, Tags, ShoppingBasket, LayoutDashboard, ReceiptText, Trophy, Truck, FolderTree, Medal } from 'lucide-react';

export type NavItem = {
  label: string;
  path: string;
  icon: LucideIcon;
  group?: string;
  /** Aparece direto na barra inferior do celular (o resto fica em "Mais"). */
  mobilePrimary?: boolean;
  /** Área de permissão: sem "ver" nela, o item some do menu. */
  area?: string;
};

export const navItems: NavItem[] = [
  { label: 'Início', path: '/dashboard', icon: LayoutDashboard, group: 'Principal', mobilePrimary: true, area: 'dashboard' },
  { label: 'Pedidos', path: '/orders', icon: ReceiptText, group: 'Principal', area: 'orders' },
  { label: 'Produtos', path: '/products', icon: Box, group: 'Operação', mobilePrimary: true, area: 'products' },
  { label: 'Estoque', path: '/inventory', icon: Boxes, group: 'Operação', mobilePrimary: true, area: 'inventory' },
  { label: 'Marcas', path: '/brands', icon: Tags, group: 'Operação', area: 'products' },
  { label: 'Compras', path: '/orders/purchases', icon: ShoppingCart, group: 'Operação', area: 'purchases' },
  { label: 'Fornecedores', path: '/contacts/suppliers', icon: Building2, group: 'Operação', area: 'suppliers' },
  { label: 'Envios', path: '/shipping', icon: Truck, group: 'Operação', area: 'shipping' },
  { label: 'Clientes', path: '/contacts/clients', icon: Users, group: 'Pessoas', mobilePrimary: true, area: 'clients' },
  { label: 'CRM', path: '/crm', icon: Medal, group: 'Pessoas', area: 'crm' },
  { label: 'Parceiros', path: '/athletes', icon: Trophy, group: 'Pessoas', area: 'partners' },
  { label: 'Enviar catálogo', path: '/catalog/send', icon: ShoppingBasket, group: 'Vendas', area: 'catalog_send' },
  { label: 'Caixa', path: '/finance/cash', icon: Wallet, group: 'Financeiro', area: 'cash' },
  { label: 'Contas', path: '/finance/accounts', icon: Landmark, group: 'Financeiro', area: 'accounts' },
  { label: 'Conciliação', path: '/finance/reconciliation', icon: ListChecks, group: 'Financeiro', area: 'accounts' },
  { label: 'Despesas', path: '/finance/expenses', icon: Receipt, group: 'Financeiro', area: 'expenses' },
  { label: 'A receber', path: '/finance/receivables', icon: HandCoins, group: 'Financeiro', area: 'receivables' },
  { label: 'Orçamento', path: '/finance/budget', icon: PiggyBank, group: 'Financeiro', area: 'budget' },
  { label: 'Para o contador', path: '/finance/export', icon: FileDown, group: 'Financeiro', area: 'accounting_export' },
  { label: 'Categorias de despesa', path: '/settings/expense-categories', icon: FolderTree, group: 'Parâmetros', area: 'expense_categories' }
];
