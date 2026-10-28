import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { getStateCarriers } from '@/services/shipping.service';
import type { Carrier } from '@/utils/carrier';

export const stateCarriersKey = ['shipping', 'stateCarriers'] as const;

/** Mapa UF → transportadora da tela Envios; enquanto carrega (ou se falhar), fica vazio e vale a regra padrão. */
export const useStateCarriers = () => {
  const query = useQuery({ queryKey: stateCarriersKey, queryFn: getStateCarriers, staleTime: 60_000 });
  const map = useMemo(
    () => new Map<string, Carrier>((query.data ?? []).map((item) => [item.state, item.carrier])),
    [query.data],
  );
  return { ...query, map };
};
