import { Navigate, useRoutes } from 'react-router-dom';
import DashboardPage from '@/pages/dashboard/DashboardPage';
import ProductsPage from '@/pages/products/ProductsPage';
import BrandsPage from '@/pages/brands/BrandsPage';
import AthletesPage from '@/pages/athletes/AthletesPage';
import InventoryPage from '@/pages/inventory/InventoryPage';
import OrdersPage from '@/pages/orders/OrdersPage';
import PurchaseOrdersPage from '@/pages/purchases/PurchaseOrdersPage';
import ClientsPage from '@/pages/contacts/ClientsPage';
import SuppliersPage from '@/pages/contacts/SuppliersPage';
import SettingsPage from '@/pages/settings/SettingsPage';
import CatalogSendPage from '@/pages/catalog/CatalogSendPage';
import ShippingPage from '@/pages/shipping/ShippingPage';
import AppLayout from '@/layouts/AppLayout';
import LoginPage from '@/pages/auth/LoginPage';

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
        { path: '/dashboard', element: <DashboardPage /> },
        { path: '/sellers', element: <Navigate to="/dashboard" replace /> },
        { path: '/products', element: <ProductsPage /> },
        { path: '/brands', element: <BrandsPage /> },
        { path: '/athletes', element: <AthletesPage /> },
        { path: '/inventory', element: <InventoryPage /> },
        { path: '/orders', element: <OrdersPage /> },
        { path: '/orders/sales', element: <Navigate to="/orders" replace /> },
        { path: '/orders/purchases', element: <PurchaseOrdersPage /> },
        { path: '/contacts/clients', element: <ClientsPage /> },
        { path: '/contacts/suppliers', element: <SuppliersPage /> },
        { path: '/settings', element: <SettingsPage /> },
        { path: '/catalog/send', element: <CatalogSendPage /> },
        { path: '/shipping', element: <ShippingPage /> }
      ]
    }
  ]);

  return element;
};

export default Router;
