import { Search } from 'lucide-react';
import { InputHTMLAttributes } from 'react';

const SearchInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
  return (
    <div className="group flex w-full min-w-0 items-center gap-2 rounded-xl border border-white/10 bg-[linear-gradient(130deg,rgba(14,26,41,0.84),rgba(11,20,34,0.7))] px-3 py-2.5 transition-all duration-200 focus-within:border-primary/45 focus-within:shadow-[0_10px_24px_rgba(15,28,45,0.42),0_0_0_3px_rgba(63,169,245,0.12)] sm:w-[22rem] sm:focus-within:-translate-y-0.5">
      <Search className="h-4 w-4 text-text-secondary/90 transition-transform duration-200 group-focus-within:scale-110 group-focus-within:text-primary" />
      <input
        {...props}
        className="min-w-0 flex-1 bg-transparent text-sm text-[#eef5ff] outline-none placeholder:text-text-secondary/75"
      />
    </div>
  );
};

export default SearchInput;
