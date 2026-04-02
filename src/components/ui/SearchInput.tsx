import { Search } from 'lucide-react';
import { InputHTMLAttributes } from 'react';

const SearchInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <div className="flex w-[19.5rem] max-w-full min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 transition focus-within:border-primary/50 sm:w-[22rem]">
      <Search className="h-4 w-4 text-text-secondary" />
      <input
        {...props}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-text-secondary"
      />
    </div>
  );
};

export default SearchInput;
