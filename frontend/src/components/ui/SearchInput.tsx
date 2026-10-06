import { Search } from 'lucide-react';
import { InputHTMLAttributes } from 'react';

const SearchInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <div className="group flex w-full min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-white/[0.06] sm:w-[22rem]">
      <Search className="h-4 w-4 text-text-secondary/90 transition-colors group-focus-within:text-primary" />
      <input
        {...props}
        className="min-w-0 flex-1 bg-transparent text-sm text-[#eef5ff] outline-none placeholder:text-text-secondary/75"
      />
    </div>
  );
};

export default SearchInput;
