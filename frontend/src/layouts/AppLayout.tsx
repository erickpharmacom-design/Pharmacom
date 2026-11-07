import { Outlet } from 'react-router-dom';
import AppSidebar from '@/components/ui/AppSidebar';
import AppTopbar from '@/components/ui/AppTopbar';
import MobileBottomNav from '@/components/ui/MobileBottomNav';
import CommandPalette from '@/components/ui/CommandPalette';
import MobileMoreSheet from '@/components/ui/MobileMoreSheet';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { logout as apiLogout } from '@/services/auth.service';
import { getFirstName } from '@/utils/format';
import { useAccess } from '@/hooks/useAccess';
import ChangePasswordScreen from '@/pages/auth/ChangePasswordScreen';

const AppLayout = () => {
  const navigate = useNavigate();
  const { isAuthenticated, tokens, clear } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const { mustChangePassword, query: accessQuery } = useAccess();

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

  // Espera saber se a senha é provisória (uma consulta rápida); se ela falhar, segue normal.
  if (accessQuery.isPending && accessQuery.fetchStatus !== 'idle') return null;
  // Senha provisória: nada do HUB abre antes da troca (o backend também recusa).
  if (mustChangePassword) return <ChangePasswordScreen onLogout={() => void handleLogout()} />;

  return (
    <div className="app-shell">
      <div className="hidden lg:block">
        <AppSidebar />
      </div>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <AppTopbar />
        <main className="scroll-area flex-1 bg-background px-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-1 sm:px-6 sm:pt-5 lg:px-10 lg:pb-12 lg:pt-9">
          <div className="w-full space-y-6 lg:space-y-8">
            <Outlet />
          </div>
        </main>
        <MobileBottomNav onOpenMore={() => setMobileMenuOpen(true)} moreOpen={mobileMenuOpen} />
      </div>
      <MobileMoreSheet
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        userLabel={getFirstName((tokens.userName && tokens.userName.trim()) || 'Usuário')}
        onLogout={() => void handleLogout()}
        logoutLoading={logoutLoading}
      />
      <CommandPalette />
    </div>
  );
};

export default AppLayout;


