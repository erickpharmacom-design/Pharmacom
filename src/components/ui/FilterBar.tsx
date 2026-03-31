import { ReactNode } from 'react';
import SearchInput from './SearchInput';

interface FilterBarProps {
  searchPlaceholder?: string;
  actions?: ReactNode;
  children?: ReactNode;
}

const FilterBar = ({ searchPlaceholder, actions, children }: FilterBarProps) => (
  <div className="flex flex-wrap items-center gap-3 justify-between bg-white/5 border border-white/10 rounded-2xl px-4 py-3">
    <div className="flex items-center gap-3">
      <SearchInput placeholder={searchPlaceholder || 'Buscar'} />
      {children}
    </div>
    {actions && <div className="flex items-center gap-2">{actions}</div>}
  </div>
);

export default FilterBar;
