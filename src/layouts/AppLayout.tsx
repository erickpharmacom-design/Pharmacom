import { Outlet } from 'react-router-dom';
import AppSidebar from '@/components/ui/AppSidebar';
import MobileBottomNav from '@/components/ui/MobileBottomNav';
import CommandPalette from '@/components/ui/CommandPalette';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

const AppLayout = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  if (!isAuthenticated) {
    return null;
  }

  return (
    <div className="app-shell">
      <div className="hidden lg:block">
        <AppSidebar />
      </div>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <main className="scroll-area flex-1 space-y-5 bg-background px-3 pb-[calc(6.8rem+env(safe-area-inset-bottom))] pt-3 sm:space-y-6 sm:px-6 sm:py-6 lg:space-y-8 lg:px-8 lg:py-6">
          <Outlet />
        </main>
        <MobileBottomNav />
      </div>
      <CommandPalette />
    </div>
  );
};

export default AppLayout;


