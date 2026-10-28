export const formatCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 }).format(value);

export const formatShortDate = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(iso));

export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(iso));

export const formatDateBR = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
};

const getPhoneParts = (input: string) => {
  const digits = input.replace(/\D/g, '').slice(0, 13);
  const hasBrazilCountryCode = digits.length > 11 && digits.startsWith('55');
  const countryCode = '55';
  const localDigits = hasBrazilCountryCode ? digits.slice(2) : digits.slice(0, 11);

  return { countryCode, localDigits };
};

export const formatPhoneBR = (input: string) => {
  const { countryCode, localDigits } = getPhoneParts(input);
  if (!localDigits) return '';

  const prefix = `+${countryCode}`;
  if (localDigits.length <= 2) return `${prefix} (${localDigits}`;

  const ddd = localDigits.slice(0, 2);
  const number = localDigits.slice(2);

  if (!number) return `${prefix} (${ddd})`;
  if (number.length <= 4) return `${prefix} (${ddd}) ${number}`;
  if (number.length <= 8) return `${prefix} (${ddd}) ${number.slice(0, 4)}-${number.slice(4)}`;

  return `${prefix} (${ddd}) ${number.slice(0, 5)}-${number.slice(5, 9)}`;
};

export const formatPhoneInput = (input: string) => {
  const digits = input.replace(/\D/g, '').slice(0, 13);
  const countryCode = digits.slice(0, 2);
  const localDigits = digits.slice(2);

  if (!countryCode) return '';

  const prefix = `+${countryCode}`;
  if (!localDigits) return prefix;
  if (localDigits.length <= 2) return `${prefix} (${localDigits}`;

  const ddd = localDigits.slice(0, 2);
  const number = localDigits.slice(2);
  if (!number) return `${prefix} (${ddd})`;
  if (number.length <= 4) return `${prefix} (${ddd}) ${number}`;
  if (number.length <= 8) return `${prefix} (${ddd}) ${number.slice(0, 4)}-${number.slice(4)}`;

  return `${prefix} (${ddd}) ${number.slice(0, 5)}-${number.slice(5, 9)}`;
};

export const isValidPhoneBR = (input: string) => {
  const { localDigits } = getPhoneParts(input);
  return localDigits.length === 10 || localDigits.length === 11;
};

export const isValidPhoneWithCountryCodeBR = (input: string) => {
  const digits = input.replace(/\D/g, '');

  return /^55\d{10,11}$/.test(digits);
};

export const getPhoneInputFeedback = (input: string) => {
  const digits = input.replace(/\D/g, '');

  if (!digits) return 'Comece pelo DDI do país. Para o Brasil, use +55.';
  if (digits.length < 2) return 'Complete o DDI do país. Para o Brasil, use +55.';
  if (!digits.startsWith('55')) return `DDI +${digits.slice(0, 2)} identificado. Para o Brasil, informe +55.`;
  if (digits.length < 4) return 'Agora informe o DDD, por exemplo +55 (34).';
  if (digits.length < 12) return 'Informe o número completo após o DDI e o DDD.';
  if (!isValidPhoneWithCountryCodeBR(digits)) return 'Telefone incompleto. Use +55 (00) 00000-0000.';

  return null;
};

export const getZipCodeDigits = (input: string) => input.replace(/\D/g, '').slice(0, 8);

export const formatZipCodeBR = (input: string) => {
  const digits = getZipCodeDigits(input);

  if (digits.length <= 5) return digits;

  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
};

export const isValidZipCodeBR = (input: string) => getZipCodeDigits(input).length === 8;

const getDateDigits = (input: string) => input.replace(/\D/g, '').slice(0, 8);
const getCnpjDigits = (input: string) => input.replace(/\D/g, '').slice(0, 14);
const getCpfDigits = (input: string) => input.replace(/\D/g, '').slice(0, 11);

export const isValidCpfBR = (input: string) => {
  const digits = getCpfDigits(input);

  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const calculateCheckDigit = (base: string, factor: number) => {
    const total = base
      .split('')
      .reduce((sum, digit) => sum + Number(digit) * factor--, 0);
    const remainder = (total * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  const firstCheckDigit = calculateCheckDigit(digits.slice(0, 9), 10);
  const secondCheckDigit = calculateCheckDigit(digits.slice(0, 10), 11);

  return (
    firstCheckDigit === Number(digits[9]) &&
    secondCheckDigit === Number(digits[10])
  );
};

export const formatDateInputBR = (input: string) => {
  const digits = getDateDigits(input);

  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;

  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

export const isValidDateInputBR = (input: string) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input);
  if (!match) return false;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || year < 1900) return false;

  const maxDay = new Date(year, month, 0).getDate();
  return day <= maxDay;
};

export const isoToDateInputBR = (value: string) => {
  const normalized = value.trim();

  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(normalized);
  if (brMatch) return normalized;

  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(normalized);
  if (isoDateMatch) {
    return `${isoDateMatch[3]}/${isoDateMatch[2]}/${isoDateMatch[1]}`;
  }

  return formatDateInputBR(normalized);
};

export const dateInputBRToIso = (value: string) => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return '';
  return `${match[3]}-${match[2]}-${match[1]}`;
};

export const formatCnpjBR = (input: string) => {
  const digits = getCnpjDigits(input);

  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }

  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
};

export const isValidCnpjBR = (input: string) => {
  const digits = getCnpjDigits(input);

  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const calculateCheckDigit = (base: string, weights: number[]) => {
    const total = base
      .split('')
      .reduce((sum, digit, index) => sum + Number(digit) * weights[index], 0);
    const remainder = total % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };

  const firstCheckDigit = calculateCheckDigit(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const secondCheckDigit = calculateCheckDigit(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);

  return (
    firstCheckDigit === Number(digits[12]) &&
    secondCheckDigit === Number(digits[13])
  );
};

export const formatCpfBR = (input: string) => {
  const digits = getCpfDigits(input);

  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }

  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
};

/** Primeiro nome para exibir no perfil ("Andre Leal Corecrm" → "Andre"). */
export const getFirstName = (fullName: string) => fullName.trim().split(/\s+/)[0] || fullName;
