import { ReactNode } from 'react';
import SearchInput from './SearchInput';
import RefreshButton from './RefreshButton';

interface FilterBarProps {
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshLabel?: string;
  actions?: ReactNode;
  children?: ReactNode;
}

// Barra aberta, sem caixa: busca e filtros à esquerda, ação principal à direita.
const FilterBar = ({
  searchPlaceholder,
  searchValue,
  onSearchChange,
  onRefresh,
  refreshing,
  refreshLabel,
  actions,
  children
}: FilterBarProps) => (
  <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
      {/* Busca e atualizar sempre na mesma linha (no celular o botão não cai sozinho embaixo). */}
      <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
        <SearchInput
          placeholder={searchPlaceholder || 'Buscar'}
          value={searchValue}
          onChange={(event) => onSearchChange?.(event.target.value)}
        />
        {onRefresh ? (
          <RefreshButton
            loading={refreshing}
            onClick={onRefresh}
            label={refreshLabel}
          />
        ) : null}
      </div>
      {children}
    </div>
    {actions && <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 sm:w-auto sm:flex-nowrap">{actions}</div>}
  </div>
);

export default FilterBar;
