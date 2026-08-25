import { Fragment, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';

export interface SelectDropdownOption {
  value: string;
  label: string;
  badge?: string;
  group?: string;
}

interface SelectDropdownProps {
  value: string;
  options: SelectDropdownOption[];
  placeholder: string;
  ariaLabel: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  contentMinWidth?: string;
}

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');

const SelectDropdown = ({
  value,
  options,
  placeholder,
  ariaLabel,
  onChange,
  disabled = false,
  loading = false,
  loadingLabel = 'Carregando...',
  searchable = false,
  searchPlaceholder = 'Buscar...',
  emptyMessage = 'Nenhuma opção encontrada.',
  contentMinWidth,
}: SelectDropdownProps) => {
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const selectedOption = options.find((option) => option.value === value);

  const filteredOptions = useMemo(() => {
    const term = normalizeSearchText(search.trim());
    if (!term) return options;
    return options.filter((option) =>
      normalizeSearchText(`${option.label} ${option.value} ${option.group || ''}`).includes(term)
    );
  }, [options, search]);

  return (
    <DropdownMenu.Root
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setSearch('');
          return;
        }
        if (searchable) window.setTimeout(() => searchRef.current?.focus(), 0);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={disabled || loading}
          className="group relative flex min-h-11 w-full items-center rounded-xl border border-white/10 bg-[#0d1724] px-3.5 py-2.5 pr-11 text-left text-sm text-[#edf5ff] outline-none transition hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-55 data-[state=open]:border-primary/60 data-[state=open]:ring-4 data-[state=open]:ring-primary/15"
          aria-label={ariaLabel}
        >
          <span className={`min-w-0 flex-1 leading-5 ${loading ? 'truncate whitespace-nowrap' : 'whitespace-normal break-words'} ${selectedOption ? 'text-[#edf5ff]' : 'text-[#70839a]'}`}>
            {loading ? loadingLabel : selectedOption?.label || placeholder}
          </span>
          <span className="pointer-events-none absolute right-3.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center">
            {loading ? (
              <span
                role="status"
                aria-label="Carregando opções"
                className="block h-5 w-5 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
              />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#6f879f] transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
            )}
          </span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          style={contentMinWidth ? { minWidth: contentMinWidth } : undefined}
          className="z-[10050] w-[var(--radix-dropdown-menu-trigger-width)] overflow-hidden rounded-xl border border-[#294158] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/70 outline-none"
        >
          {searchable && (
            <div className="p-1 pb-1.5">
              <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#08121d] px-2.5 py-2 focus-within:border-primary/45">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#6f879f]" />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape') event.stopPropagation();
                  }}
                  placeholder={searchPlaceholder}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[#edf5ff] outline-none placeholder:text-[#60758b]"
                />
              </div>
            </div>
          )}

          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={onChange}
            className="max-h-52 overflow-y-auto p-0.5"
          >
            {filteredOptions.map((option, index) => {
              const showGroup = Boolean(option.group) && option.group !== filteredOptions[index - 1]?.group;
              return (
                <Fragment key={option.value}>
                  {showGroup && (
                    <DropdownMenu.Label className="px-2.5 pb-1 pt-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-[#60758b] first:pt-1">
                      Região {option.group}
                    </DropdownMenu.Label>
                  )}
                  <DropdownMenu.RadioItem
                    value={option.value}
                    className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm text-[#b9c8d8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/[0.12] data-[state=checked]:text-[#9dd3fa]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {option.badge && (
                        <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.05] px-1.5 text-[10px] font-semibold uppercase text-[#8fa5bb]">
                          {option.badge}
                        </span>
                      )}
                      <span className="min-w-0 whitespace-normal break-words font-medium leading-5">{option.label}</span>
                    </span>
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                      <DropdownMenu.ItemIndicator>
                        <Check className="h-4 w-4" />
                      </DropdownMenu.ItemIndicator>
                    </span>
                  </DropdownMenu.RadioItem>
                </Fragment>
              );
            })}
          </DropdownMenu.RadioGroup>

          {filteredOptions.length === 0 && (
            <p className="px-3 py-5 text-center text-xs text-[#7890a8]">{emptyMessage}</p>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

export default SelectDropdown;
