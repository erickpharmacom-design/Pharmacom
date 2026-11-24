import { Navigate, useRoutes } from 'react-router-dom';
import DashboardPage from '@/pages/dashboard/DashboardPage';
import ProductsPage from '@/pages/products/ProductsPage';
import BrandsPage from '@/pages/brands/BrandsPage';
import AthletesPage from '@/pages/athletes/AthletesPage';
import InventoryPage from '@/pages/inventory/InventoryPage';
import OrdersPage from '@/pages/orders/OrdersPage';
import PurchaseOrdersPage from '@/pages/purchases/PurchaseOrdersPage';
import CashPage from '@/pages/finance/CashPage';
import AccountingExportPage from '@/pages/finance/AccountingExportPage';
import ReconciliationPage from '@/pages/finance/ReconciliationPage';
import ClientsPage from '@/pages/contacts/ClientsPage';
import CrmPage from '@/pages/crm/CrmPage';
import SuppliersPage from '@/pages/contacts/SuppliersPage';
import SettingsPage from '@/pages/settings/SettingsPage';
import CatalogSendPage from '@/pages/catalog/CatalogSendPage';
import ShippingPage from '@/pages/shipping/ShippingPage';
import AppLayout from '@/layouts/AppLayout';
import LoginPage from '@/pages/auth/LoginPage';
import PermissionsPage from '@/pages/settings/PermissionsPage';
import ExpenseCategoriesPage from '@/pages/settings/ExpenseCategoriesPage';
import AccountsPage from '@/pages/finance/AccountsPage';
import ExpensesPage from '@/pages/finance/ExpensesPage';
import BudgetPage from '@/pages/finance/BudgetPage';
import ReceivablesPage from '@/pages/finance/ReceivablesPage';
import { RequireArea, RequireOwner } from '@/components/RequireAccess';

const Router = () => {
  const element = useRoutes([
    {
      path: '/login',
      element: <LoginPage />
    },
    {
      path: '/',
      element: <AppLayout />,
      children: [
        { path: '/', element: <Navigate to="/dashboard" replace /> },
        { path: '/dashboard', element: <RequireArea area="dashboard" redirect><DashboardPage /></RequireArea> },
        { path: '/sellers', element: <Navigate to="/dashboard" replace /> },
        { path: '/products', element: <RequireArea area="products"><ProductsPage /></RequireArea> },
        { path: '/brands', element: <RequireArea area="products"><BrandsPage /></RequireArea> },
        { path: '/athletes', element: <RequireArea area="partners"><AthletesPage /></RequireArea> },
        { path: '/inventory', element: <RequireArea area="inventory"><InventoryPage /></RequireArea> },
        { path: '/orders', element: <RequireArea area="orders"><OrdersPage /></RequireArea> },
        { path: '/orders/sales', element: <Navigate to="/orders" replace /> },
        { path: '/orders/purchases', element: <RequireArea area="purchases"><PurchaseOrdersPage /></RequireArea> },
        { path: '/contacts/clients', element: <RequireArea area="clients"><ClientsPage /></RequireArea> },
        { path: '/crm', element: <RequireArea area="crm"><CrmPage /></RequireArea> },
        { path: '/contacts/suppliers', element: <RequireArea area="suppliers"><SuppliersPage /></RequireArea> },
        { path: '/settings', element: <SettingsPage /> },
        { path: '/settings/expense-categories', element: <RequireArea area="expense_categories"><ExpenseCategoriesPage /></RequireArea> },
        { path: '/settings/permissions', element: <RequireOwner><PermissionsPage /></RequireOwner> },
        { path: '/catalog/send', element: <RequireArea area="catalog_send"><CatalogSendPage /></RequireArea> },
        { path: '/finance/accounts', element: <RequireArea area="accounts"><AccountsPage /></RequireArea> },
        { path: '/finance/reconciliation', element: <RequireArea area="accounts"><ReconciliationPage /></RequireArea> },
        { path: '/finance/expenses', element: <RequireArea area="expenses"><ExpensesPage /></RequireArea> },
        { path: '/finance/budget', element: <RequireArea area="budget"><BudgetPage /></RequireArea> },
        { path: '/finance/receivables', element: <RequireArea area="receivables"><ReceivablesPage /></RequireArea> },
        { path: '/finance/cash', element: <RequireArea area="cash"><CashPage /></RequireArea> },
        { path: '/finance/export', element: <RequireArea area="accounting_export"><AccountingExportPage /></RequireArea> },
        { path: '/shipping', element: <RequireArea area="shipping"><ShippingPage /></RequireArea> }
      ]
    }
  ]);

  return element;
};

export default Router;
