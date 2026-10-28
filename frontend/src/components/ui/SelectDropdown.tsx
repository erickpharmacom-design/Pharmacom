import { Fragment, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { GLASS_INPUT, GLASS_POPOVER } from '@/styles/glass';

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
  /** Campo no padrão vidro dos modais escuros. */
  glass?: boolean;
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
  glass = false,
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
          className={
            glass
              ? `group relative flex min-h-11 w-full items-center px-3.5 py-2 pr-10 text-left text-sm text-text-primary outline-none ${GLASS_INPUT} focus-visible:border-primary/40 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-primary/40`
              : 'group relative flex min-h-10 w-full items-center rounded-lg bg-white/[0.045] px-3 py-2 pr-10 text-left text-sm text-text-primary outline-none transition-colors hover:bg-white/[0.07] focus-visible:ring-1 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:bg-white/[0.07] data-[state=open]:ring-1 data-[state=open]:ring-primary/60'
          }
          aria-label={ariaLabel}
        >
          <span className={`min-w-0 flex-1 leading-5 ${loading ? 'truncate whitespace-nowrap' : 'whitespace-normal break-words'} ${selectedOption ? 'text-text-primary' : 'text-text-muted'}`}>
            {loading ? loadingLabel : selectedOption?.label || placeholder}
          </span>
          <span className="pointer-events-none absolute right-3 top-1/2 flex h-4 w-4 -translate-y-1/2 items-center justify-center">
            {loading ? (
              <span
                role="status"
                aria-label="Carregando opções"
                className="block h-4 w-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
              />
            ) : (
              <ChevronDown className="h-4 w-4 text-text-secondary transition-transform duration-200 group-data-[state=open]:rotate-180" />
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
          className={`z-[10050] w-[var(--radix-dropdown-menu-trigger-width)] overflow-hidden rounded-xl p-1 outline-none ${GLASS_POPOVER}`}
        >
          {searchable && (
            <div className="p-0.5 pb-1">
              <div className="flex h-9 items-center gap-2 rounded-lg bg-white/[0.045] px-2.5 focus-within:ring-1 focus-within:ring-primary/60">
                <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape') event.stopPropagation();
                  }}
                  placeholder={searchPlaceholder}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-text-primary outline-none placeholder:text-text-muted focus-visible:outline-none"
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
                    <DropdownMenu.Label className="px-2.5 pb-1 pt-2 text-[12px] text-text-muted first:pt-1">
                      Região {option.group}
                    </DropdownMenu.Label>
                  )}
                  <DropdownMenu.RadioItem
                    value={option.value}
                    className="flex min-h-9 cursor-pointer select-none items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-sm text-text-primary outline-none data-[highlighted]:bg-white/[0.07] data-[state=checked]:font-medium"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {option.badge && (
                        <span className="w-7 shrink-0 text-[12px] tabular-nums text-text-muted">
                          {option.badge}
                        </span>
                      )}
                      <span className="min-w-0 whitespace-normal break-words leading-5">{option.label}</span>
                    </span>
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                      <DropdownMenu.ItemIndicator>
                        <Check className="h-4 w-4 text-primary" />
                      </DropdownMenu.ItemIndicator>
                    </span>
                  </DropdownMenu.RadioItem>
                </Fragment>
              );
            })}
          </DropdownMenu.RadioGroup>

          {filteredOptions.length === 0 && (
            <p className="px-3 py-5 text-center text-[13px] text-text-secondary">{emptyMessage}</p>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

export default SelectDropdown;
