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
  <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
    <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:w-auto">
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
      {children}
    </div>
    {actions && <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 sm:w-auto sm:flex-nowrap sm:justify-start">{actions}</div>}
  </div>
);

export default FilterBar;
