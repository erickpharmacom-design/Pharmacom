import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { getCurrentUserId } from '@/lib/api';
import { getMyAccess, type Action } from '@/services/access.service';
import { navItems, type NavItem } from '@/constants/nav';

export const accessKeys = {
  me: (userId: string | null) => ['access', 'me', userId] as const,
  users: () => ['access', 'users'] as const
};

/**
 * Permissões do usuário logado. Enquanto carrega (ou se falhar), libera a tela: quem bloqueia de
 * verdade é o backend (403), o front só esconde o que o usuário não pode usar.
 */
export const useAccess = () => {
  const userId = getCurrentUserId();
  const query = useQuery({
    queryKey: accessKeys.me(userId),
    queryFn: getMyAccess,
    enabled: Boolean(userId),
    staleTime: 60_000,
    refetchOnWindowFocus: true
  });
  const data = query.data;

  const can = useCallback(
    (area: string, action: Action = 'view') => (data ? data.isOwner || data.permissions[area]?.[action] === true : true),
    [data]
  );

  return { can, isOwner: data?.isOwner ?? false, mustChangePassword: data?.mustChangePassword ?? false, ready: Boolean(data), query };
};

export const PERMISSIONS_NAV_ITEM: NavItem = {
  label: 'Permissões',
  path: '/settings/permissions',
  icon: ShieldCheck,
  group: 'Configurações'
};

/** Menu que o usuário pode ver; o proprietário ganha "Permissões". */
export const useNavItems = () => {
  const { can, isOwner } = useAccess();
  return useMemo(
    () => [...navItems.filter((item) => !item.area || can(item.area)), ...(isOwner ? [PERMISSIONS_NAV_ITEM] : [])],
    [can, isOwner]
  );
};
