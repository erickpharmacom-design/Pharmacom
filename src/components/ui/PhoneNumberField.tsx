import { useMemo } from 'react';
import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode
} from 'libphonenumber-js';
import SelectDropdown, { type SelectDropdownOption } from './SelectDropdown';

export interface PhoneFieldValue {
  country: CountryCode;
  nationalNumber: string;
}

export const DEFAULT_PHONE_COUNTRY: CountryCode = 'BR';

const PRIORITY_COUNTRIES: CountryCode[] = ['BR', 'PY'];

const MAX_NATIONAL_DIGITS = 14;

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

export const phoneDigitsToFieldValue = (digits: string): PhoneFieldValue => {
  const cleaned = digits.replace(/\D/g, '');
  if (!cleaned) return { country: DEFAULT_PHONE_COUNTRY, nationalNumber: '' };

  const parsed = parsePhoneNumberFromString(`+${cleaned}`);
  if (!parsed) return { country: DEFAULT_PHONE_COUNTRY, nationalNumber: cleaned };

  return {
    country: (parsed.country ?? DEFAULT_PHONE_COUNTRY) as CountryCode,
    nationalNumber: parsed.formatNational()
  };
};

export const phoneFieldValueToDigits = (value: PhoneFieldValue): string | null => {
  if (!value.nationalNumber.trim()) return null;
  const parsed = parsePhoneNumberFromString(value.nationalNumber, value.country);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number.replace('+', '');
};

export const isPhoneFieldValueValid = (value: PhoneFieldValue): boolean =>
  phoneFieldValueToDigits(value) !== null;

export const getPhoneFieldFeedback = (value: PhoneFieldValue): string | null => {
  if (!value.nationalNumber.trim()) return 'Selecione o país e informe o número do telefone.';

  const parsed = parsePhoneNumberFromString(value.nationalNumber, value.country);
  if (!parsed || !parsed.isValid()) {
    return 'Número incompleto ou inválido para o país selecionado.';
  }

  return `Confirmado: ${parsed.formatInternational()}`;
};

const inputClassName =
  'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';

interface PhoneNumberFieldProps {
  value: PhoneFieldValue;
  onChange: (value: PhoneFieldValue) => void;
  disabled?: boolean;
}

const PhoneNumberField = ({ value, onChange, disabled = false }: PhoneNumberFieldProps) => {
  const countryOptions = useMemo<SelectDropdownOption[]>(() => {
    const allCountries = getCountries() as CountryCode[];
    const remaining = allCountries
      .filter((iso) => !PRIORITY_COUNTRIES.includes(iso))
      .sort((a, b) => getCountryName(a).localeCompare(getCountryName(b), 'pt-BR'));

    return [...PRIORITY_COUNTRIES, ...remaining].map((iso) => ({
      value: iso,
      label: getCountryName(iso),
      badge: `+${getCountryCallingCode(iso)}`
    }));
  }, []);

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <div className="w-full shrink-0 sm:w-44">
        <SelectDropdown
          value={value.country}
          options={countryOptions}
          onChange={(iso) => onChange({ country: iso as CountryCode, nationalNumber: '' })}
          placeholder="País"
          ariaLabel="País do telefone"
          disabled={disabled}
          searchable
          searchPlaceholder="Buscar país"
          contentMinWidth="min(18rem, 85vw)"
        />
      </div>
      <input
        type="text"
        inputMode="tel"
        autoComplete="tel-national"
        disabled={disabled}
        maxLength={24}
        value={value.nationalNumber}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, '').slice(0, MAX_NATIONAL_DIGITS);
          onChange({ country: value.country, nationalNumber: new AsYouType(value.country).input(digits) });
        }}
        placeholder="Número"
        className={inputClassName}
      />
    </div>
  );
};

export default PhoneNumberField;
