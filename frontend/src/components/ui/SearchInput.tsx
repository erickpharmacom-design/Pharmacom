import { Search } from 'lucide-react';
import { InputHTMLAttributes } from 'react';

const SearchInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <label className="group flex h-10 w-full min-w-0 items-center gap-2.5 rounded-lg bg-white/[0.045] px-3 transition-colors focus-within:bg-white/[0.07] focus-within:ring-1 focus-within:ring-primary/60 sm:w-[22rem]">
      <Search className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-focus-within:text-primary" aria-hidden="true" />
      <input
        type="search"
        {...props}
        className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted [&::-webkit-search-cancel-button]:hidden"
      />
    </label>
  );
};

export default SearchInput;
