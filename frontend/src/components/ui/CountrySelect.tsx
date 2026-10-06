import { useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Search } from 'lucide-react';
import * as FlagComponents from 'country-flag-icons/react/3x2';
import { getCountries, getCountryCallingCode, type CountryCode } from 'libphonenumber-js';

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
}

const CountrySelect = ({ value, onChange, disabled = false }: CountrySelectProps) => {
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
          className="group flex h-[46px] shrink-0 items-center gap-1.5 rounded-lg border border-white/12 bg-surface/70 px-3 text-sm text-[#eef3f9] outline-none transition hover:border-white/25 disabled:cursor-not-allowed disabled:opacity-55 data-[state=open]:border-primary/80 data-[state=open]:ring-4 data-[state=open]:ring-primary/25"
        >
          <FlagIcon iso={value} />
          <span className="tabular-nums">+{selected?.callingCode ?? ''}</span>
          <ChevronDown className="h-3.5 w-3.5 text-[#6f879f] transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className="z-[10050] w-[300px] max-w-[88vw] overflow-hidden rounded-xl border border-[#294158] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/70 outline-none"
        >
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
                placeholder="Buscar país ou DDI"
                className="min-w-0 flex-1 bg-transparent text-xs text-[#edf5ff] outline-none placeholder:text-[#60758b]"
              />
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto p-0.5">
            {filteredCountries.map((country) => (
              <DropdownMenu.Item
                key={country.iso}
                onSelect={() => onChange(country.iso)}
                className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-[#b9c8d8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white"
              >
                <FlagIcon iso={country.iso} />
                <span className="min-w-0 flex-1 truncate font-medium leading-5">{country.name}</span>
                <span className="shrink-0 text-xs text-[#8fa5bb] tabular-nums">+{country.callingCode}</span>
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  {country.iso === value ? <Check className="h-4 w-4 text-primary" /> : null}
                </span>
              </DropdownMenu.Item>
            ))}
            {filteredCountries.length === 0 && (
              <p className="px-3 py-5 text-center text-xs text-[#7890a8]">Nenhum país encontrado.</p>
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

export default CountrySelect;
