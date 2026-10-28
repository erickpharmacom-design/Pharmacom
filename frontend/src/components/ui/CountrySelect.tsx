import { useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Search } from 'lucide-react';
import * as FlagComponents from 'country-flag-icons/react/3x2';
import { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js';
import { GLASS_INPUT, GLASS_POPOVER } from '@/styles/glass';

const PRIORITY_COUNTRIES: CountryCode[] = ['BR', 'PY'];

const FLAGS = FlagComponents as unknown as Record<string, (props: { className?: string }) => JSX.Element>;

const displayNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['pt-BR'], { type: 'region' })
    : null;

const getCountryName = (iso: CountryCode) => {
  try {
    return displayNames?.of(iso) ?? iso;
  } catch {
    return iso;
  }
};

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

const FlagIcon = ({ iso, className = 'h-4 w-6' }: { iso: string; className?: string }) => {
  const Component = FLAGS[iso];
  if (!Component) return <span className={`inline-block shrink-0 rounded-sm bg-white/10 ${className}`} />;
  return <Component className={`inline-block shrink-0 rounded-sm object-cover ${className}`} />;
};

interface CountryOption {
  iso: CountryCode;
  name: string;
  callingCode: string;
}

export interface CountrySelectProps {
  value: CountryCode;
  onChange: (iso: CountryCode) => void;
  disabled?: boolean;
  /** Campo no padrão vidro dos modais escuros. */
  glass?: boolean;
}

const CountrySelect = ({ value, onChange, disabled = false, glass = false }: CountrySelectProps) => {
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const countries = useMemo<CountryOption[]>(() => {
    const allCountries = getCountries() as CountryCode[];
    const remaining = allCountries
      .filter((iso) => !PRIORITY_COUNTRIES.includes(iso))
      .sort((a, b) => getCountryName(a).localeCompare(getCountryName(b), 'pt-BR'));

    return [...PRIORITY_COUNTRIES, ...remaining].map((iso) => ({
      iso,
      name: getCountryName(iso),
      callingCode: getCountryCallingCode(iso)
    }));
  }, []);

  const filteredCountries = useMemo(() => {
    const term = normalizeSearchText(search.trim());
    if (!term) return countries;
    return countries.filter(
      (country) =>
        normalizeSearchText(country.name).includes(term) || country.callingCode.includes(term.replace(/\D/g, ''))
    );
  }, [countries, search]);

  const selected = countries.find((country) => country.iso === value);

  return (
    <DropdownMenu.Root
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setSearch('');
          return;
        }
        window.setTimeout(() => searchRef.current?.focus(), 0);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label="País do telefone"
          className={
            glass
              ? `group flex h-11 shrink-0 items-center gap-1.5 px-3.5 text-sm text-text-primary outline-none ${GLASS_INPUT} focus-visible:border-primary/40 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-primary/40`
              : 'group flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.045] px-3 text-sm text-text-primary outline-none transition-colors hover:bg-white/[0.07] focus-visible:ring-1 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:bg-white/[0.07] data-[state=open]:ring-1 data-[state=open]:ring-primary/60'
          }
        >
          <FlagIcon iso={value} />
          <span className="tabular-nums">+{selected?.callingCode ?? ''}</span>
          <ChevronDown className="h-3.5 w-3.5 text-text-secondary transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className={`z-[10050] w-[300px] max-w-[88vw] overflow-hidden rounded-xl p-1 outline-none ${GLASS_POPOVER}`}
        >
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
                placeholder="Buscar país ou DDI"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-text-primary outline-none placeholder:text-text-muted"
              />
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto p-0.5">
            {filteredCountries.map((country) => (
              <DropdownMenu.Item
                key={country.iso}
                onSelect={() => onChange(country.iso)}
                className="flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm text-text-primary outline-none data-[highlighted]:bg-white/[0.07]"
              >
                <FlagIcon iso={country.iso} />
                <span className="min-w-0 flex-1 truncate leading-5">{country.name}</span>
                <span className="shrink-0 text-[12.5px] tabular-nums text-text-muted">+{country.callingCode}</span>
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  {country.iso === value ? <Check className="h-4 w-4 text-primary" /> : null}
                </span>
              </DropdownMenu.Item>
            ))}
            {filteredCountries.length === 0 && (
              <p className="px-3 py-5 text-center text-[13px] text-text-secondary">Nenhum país encontrado.</p>
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

export default CountrySelect;
