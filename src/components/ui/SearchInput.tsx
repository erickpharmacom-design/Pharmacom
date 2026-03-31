import { Search } from 'lucide-react';
import { InputHTMLAttributes } from 'react';

const SearchInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 focus-within:border-primary/50 transition">
      <Search className="h-4 w-4 text-text-secondary" />
      <input
        {...props}
        className="bg-transparent outline-none text-sm flex-1 placeholder:text-text-secondary"
      />
    </div>
  );
};

export default SearchInput;
