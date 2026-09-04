import { lazy, Suspense } from 'react';
import { AsYouType, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export interface PhoneFieldValue {
  country: CountryCode;
  nationalNumber: string;
}

export const DEFAULT_PHONE_COUNTRY: CountryCode = 'BR';

const MAX_NATIONAL_DIGITS = 14;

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

export const formatPhoneDisplay = (digits: string): string => {
  const cleaned = digits.replace(/\D/g, '');
  if (!cleaned) return '';

  const parsed = parsePhoneNumberFromString(`+${cleaned}`);
  return parsed ? parsed.formatInternational() : `+${cleaned}`;
};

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

// Carrega sob demanda: essa dependencia embute os ~250 SVGs de bandeiras
// (country-flag-icons), entao so deve custar bundle quando o campo de
// telefone de fato abre, nao no carregamento inicial do app.
const CountrySelect = lazy(() => import('./CountrySelect'));

const CountrySelectFallback = () => (
  <div className="flex h-[46px] w-[92px] shrink-0 animate-pulse items-center gap-1.5 rounded-lg border border-white/12 bg-surface/70 px-3">
    <span className="h-4 w-6 rounded-sm bg-white/10" />
    <span className="h-3 w-8 rounded bg-white/10" />
  </div>
);

interface PhoneNumberFieldProps {
  value: PhoneFieldValue;
  onChange: (value: PhoneFieldValue) => void;
  disabled?: boolean;
}

const PhoneNumberField = ({ value, onChange, disabled = false }: PhoneNumberFieldProps) => {
  return (
    <div className="flex gap-2">
      <Suspense fallback={<CountrySelectFallback />}>
        <CountrySelect
          value={value.country}
          onChange={(iso) => onChange({ country: iso, nationalNumber: '' })}
          disabled={disabled}
        />
      </Suspense>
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
