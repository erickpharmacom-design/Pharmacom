import { Outlet } from 'react-router-dom';
import AppSidebar from '@/components/ui/AppSidebar';
import AppTopbar from '@/components/ui/AppTopbar';
import MobileBottomNav from '@/components/ui/MobileBottomNav';
import CommandPalette from '@/components/ui/CommandPalette';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import { logout as apiLogout } from '@/services/auth.service';

const AppLayout = () => {
  const navigate = useNavigate();
  const { isAuthenticated, tokens, clear } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);

  useBodyScrollLock(mobileMenuOpen);

  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/login', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    const handler = () => {
      clear();
      navigate('/login', { replace: true });
    };
    window.addEventListener('pharmacom:unauthorized', handler);
    return () => window.removeEventListener('pharmacom:unauthorized', handler);
  }, [clear, navigate]);

  if (!isAuthenticated) {
    return null;
  }

  const handleLogout = async () => {
    if (logoutLoading) return;
    setLogoutLoading(true);

    try {
      if (tokens.access) {
        await apiLogout(tokens.access);
      }
    } catch {
    } finally {
      setMobileMenuOpen(false);
      clear();
      navigate('/login', { replace: true });
      setLogoutLoading(false);
    }
  };

  return (
    <div className="app-shell">
      <div className="hidden lg:block">
        <AppSidebar />
      </div>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <AppTopbar
          onLogout={() => void handleLogout()}
          logoutLoading={logoutLoading}
        />
        <main className="scroll-area flex-1 bg-background px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-10 lg:pb-12 lg:pt-9">
          <div className="mx-auto w-full max-w-[1400px] space-y-6 lg:space-y-8">
            <Outlet />
          </div>
        </main>
        <MobileBottomNav onOpenMore={() => setMobileMenuOpen(true)} />
      </div>
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-black/65 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Fechar menu"
          />
          <div className="relative h-full">
            <AppSidebar
              mobile
              onNavigate={() => setMobileMenuOpen(false)}
              onRequestClose={() => setMobileMenuOpen(false)}
            />
          </div>
        </div>
      ) : null}
      <CommandPalette />
    </div>
  );
};

export default AppLayout;


