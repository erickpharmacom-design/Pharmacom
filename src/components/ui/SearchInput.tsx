import { Search } from 'lucide-react';
import { InputHTMLAttributes } from 'react';

const SearchInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <div className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-[#0d1828]/80 px-3 py-2.5 transition focus-within:border-primary/50 focus-within:shadow-[0_0_0_3px_rgba(63,169,245,0.14)] sm:w-[22rem]">
      <Search className="h-4 w-4 text-text-secondary/90" />
      <input
        {...props}
        className="min-w-0 flex-1 bg-transparent text-sm text-[#eef5ff] outline-none placeholder:text-text-secondary/75"
      />
    </div>
  );
};

export default SearchInput;
