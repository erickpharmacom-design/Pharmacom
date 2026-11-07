import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import EmptyState from '@/components/ui/EmptyState';
import { useAccess, useNavItems } from '@/hooks/useAccess';

const NoAccess = () => (
  <EmptyState title="Sem acesso a esta tela" description="Peça ao proprietário do HUB para liberar esta área nas permissões." />
);

/** Tela de uma área: sem permissão de ver, mostra o aviso (a tela inicial leva ao primeiro destino liberado). */
export const RequireArea = ({ area, children, redirect = false }: { area: string; children: ReactNode; redirect?: boolean }) => {
  const { can } = useAccess();
  const items = useNavItems();
  if (can(area)) return <>{children}</>;
  if (redirect && items[0]) return <Navigate to={items[0].path} replace />;
  return <NoAccess />;
};

export const RequireOwner = ({ children }: { children: ReactNode }) => {
  const { isOwner, ready } = useAccess();
  if (!ready) return null;
  return isOwner ? <>{children}</> : <NoAccess />;
};
