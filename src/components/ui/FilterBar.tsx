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
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <SearchInput
        placeholder={searchPlaceholder || 'Buscar'}
        value={searchValue}
        onChange={(event) => onSearchChange?.(event.target.value)}
      />
      {children}
    </div>
    {actions && <div className="flex items-center gap-2">{actions}</div>}
  </div>
);

export default FilterBar;
