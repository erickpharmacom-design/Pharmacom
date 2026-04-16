import { ReactNode } from 'react';
import SearchInput from './SearchInput';

interface FilterBarProps {
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  actions?: ReactNode;
  children?: ReactNode;
}

const FilterBar = ({ searchPlaceholder, searchValue, onSearchChange, actions, children }: FilterBarProps) => (
  <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#0d1828]/72 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <SearchInput
        placeholder={searchPlaceholder || 'Buscar'}
        value={searchValue}
        onChange={(event) => onSearchChange?.(event.target.value)}
      />
      {children}
    </div>
    {actions && <div className="flex w-full items-center justify-end gap-2 sm:w-auto sm:justify-start">{actions}</div>}
  </div>
);

export default FilterBar;
