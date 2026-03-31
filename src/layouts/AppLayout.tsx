import { Outlet } from 'react-router-dom';
import AppSidebar from '@/components/ui/AppSidebar';
import AppTopbar from '@/components/ui/AppTopbar';
import CommandPalette from '@/components/ui/CommandPalette';

const AppLayout = () => {
  return (
    <div className="app-shell">
      <AppSidebar />
      <div className="flex-1 flex flex-col min-h-screen">
        <AppTopbar />
        <main className="flex-1 px-8 py-6 space-y-8 bg-background scroll-area">
          <Outlet />
        </main>
      </div>
      <CommandPalette />
    </div>
  );
};

export default AppLayout;
