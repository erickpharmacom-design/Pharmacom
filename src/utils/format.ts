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

const getPhoneParts = (input: string) => {
  const digits = input.replace(/\D/g, '').slice(0, 13);
  const hasCountryCode = digits.length > 11 && digits.startsWith('55');
  const localDigits = hasCountryCode ? digits.slice(2) : digits.slice(0, 11);

  return { hasCountryCode, countryCode: hasCountryCode ? '55' : '', localDigits };
};

export const formatPhoneBR = (input: string) => {
  const { hasCountryCode, countryCode, localDigits } = getPhoneParts(input);
  const prefix = hasCountryCode ? `+${countryCode} ` : '';

  if (!localDigits) return prefix;
  if (localDigits.length <= 2) return `${prefix}(${localDigits}`;

  const ddd = localDigits.slice(0, 2);
  const number = localDigits.slice(2);

  if (!number) return `${prefix}(${ddd})`;
  if (number.length <= 4) return `${prefix}(${ddd}) ${number}`;
  if (number.length <= 8) return `${prefix}(${ddd}) ${number.slice(0, 4)}-${number.slice(4)}`;

  return `${prefix}(${ddd}) ${number.slice(0, 5)}-${number.slice(5, 9)}`;
};

export const isValidPhoneBR = (input: string) => {
  const { localDigits } = getPhoneParts(input);
  return localDigits.length === 10 || localDigits.length === 11;
};

export const getZipCodeDigits = (input: string) => input.replace(/\D/g, '').slice(0, 8);

export const formatZipCodeBR = (input: string) => {
  const digits = getZipCodeDigits(input);

  if (digits.length <= 5) return digits;

  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
};
