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
  <div className="flex flex-col gap-3 rounded-2xl border border-white/8 bg-[linear-gradient(140deg,rgba(19,31,47,0.7),rgba(11,20,34,0.58))] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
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
