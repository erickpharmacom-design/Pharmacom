const getEnv = (key: string) =>
  import.meta.env[key as keyof ImportMetaEnv] as string | undefined;

export const backendHost = getEnv('VITE_BACKEND_HOST') || getEnv('BACKEND_HOST');
export const backendClientId =
  getEnv('VITE_BACKEND_CLIENT_ID') || getEnv('BACKEND_CLIENT_ID');
export const websiteBackendHost = backendHost
  ? `${backendHost.replace(/\/$/, '')}/website`
  : '';

export const ACCESS_KEY = 'pharmacom_access_token';
export const USER_ID_KEY = 'pharmacom_user_id';
export const USER_NAME_KEY = 'pharmacom_user_name';

export const getAccessToken = () => {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(ACCESS_KEY) || '';
};

export const clearSession = () => {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(ACCESS_KEY);
  window.sessionStorage.removeItem('pharmacom_refresh_token');
  window.sessionStorage.removeItem('pharmacom_session_id');
  window.sessionStorage.removeItem(USER_ID_KEY);
  window.sessionStorage.removeItem('pharmacom_user_email');
  window.sessionStorage.removeItem(USER_NAME_KEY);
};

export const notifyUnauthorized = () => {
  clearSession();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pharmacom:unauthorized'));
  }
};

export const getCurrentUserId = () => {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(USER_ID_KEY) || '';
};

export const getCurrentUserName = () => {
  if (typeof window === 'undefined') return '';
  return window.sessionStorage.getItem(USER_NAME_KEY) || '';
};

export const getErrorMessage = (data: unknown): string | undefined => {
  if (!data || typeof data !== 'object') return undefined;
  const value = data as Record<string, unknown>;
  const payload = Array.isArray(value.payload) ? value.payload[0] : null;
  const payloadMessage =
    payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>).message
      : undefined;
  if (typeof payloadMessage === 'string') return payloadMessage;
  const message = value.message;
  return typeof message === 'string' ? message : undefined;
};

export const parseNumberSafe = (value: unknown, fallback = 0): number => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }

  if (typeof value === 'string') {
    const normalized = value.trim();
    if (!normalized) return fallback;
    const raw = normalized.replace(/[^\d,.-]/g, '');
    if (!raw) return fallback;

    const hasComma = raw.includes(',');
    const hasDot = raw.includes('.');

    let candidate = raw;
    if (hasComma && hasDot) {
      candidate = raw.replace(/\./g, '').replace(',', '.');
    } else if (hasComma) {
      candidate = raw.replace(',', '.');
    }

    const parsed = Number(candidate);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  if (typeof value === 'boolean' || value == null) return fallback;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
