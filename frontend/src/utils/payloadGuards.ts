const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Object.prototype.toString.call(value) === '[object Object]';

const isDateLikeFieldKey = (key: string) => {
  if (!key) return false;
  return (
    key === 'date' ||
    key.endsWith('_date') ||
    key.endsWith('Date') ||
    key.endsWith('_at')
  );
};

export const normalizeOptionalDate = (value: unknown): string | null => {
  if (value == null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }

  if (typeof value !== 'string') {
    const textValue = String(value).trim();
    return textValue ? textValue : null;
  }

  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export const sanitizeDateLikeFields = <T>(input: T): T => {
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeDateLikeFields(item)) as T;
  }

  if (!isPlainObject(input)) {
    return input;
  }

  const entries = Object.entries(input).map(([key, value]) => {
    if (isDateLikeFieldKey(key)) {
      return [key, normalizeOptionalDate(value)];
    }

    if (isPlainObject(value) || Array.isArray(value)) {
      return [key, sanitizeDateLikeFields(value)];
    }

    return [key, value];
  });

  return Object.fromEntries(entries) as T;
};
