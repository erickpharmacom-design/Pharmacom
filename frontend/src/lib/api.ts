import { resolveWebsiteHost } from '@/utils/websiteHost';

const getEnv = (key: string) =>
  import.meta.env[key as keyof ImportMetaEnv] as string | undefined;

export const backendHost = getEnv('VITE_BACKEND_HOST') || getEnv('BACKEND_HOST');
export const backendClientId =
  getEnv('VITE_BACKEND_CLIENT_ID') || getEnv('BACKEND_CLIENT_ID');
export const websiteBackendHost = backendHost
  ? `${backendHost.replace(/\/$/, '')}/website`
  : '';
export const authWebsiteHost = resolveWebsiteHost(getEnv('VITE_AUTH_API_URL'), websiteBackendHost);
export const usesOwnDashboardApi = Boolean(getEnv('VITE_DASHBOARD_API_URL')?.trim());
export const contactsWebsiteHost = resolveWebsiteHost(getEnv('VITE_CONTACTS_API_URL'), websiteBackendHost);
export const partnersWebsiteHost = resolveWebsiteHost(getEnv('VITE_PARTNERS_API_URL'), websiteBackendHost);
export const catalogWebsiteHost = resolveWebsiteHost(getEnv('VITE_CATALOG_API_URL'), websiteBackendHost);
// Estoque, venda manual (clientes/produtos da Meta, registrar venda) e envio do catálogo ao cliente.
export const usesOwnOperationsApi = Boolean(getEnv('VITE_OPERATIONS_API_URL')?.trim());
export const operationsWebsiteHost = resolveWebsiteHost(getEnv('VITE_OPERATIONS_API_URL'), websiteBackendHost);
export const dashboardWebsiteHost = resolveWebsiteHost(
  getEnv('VITE_DASHBOARD_API_URL'),
  websiteBackendHost
);

export const ACCESS_KEY = 'pharmacom_access_token';
export const USER_ID_KEY = 'pharmacom_user_id';
export const USER_NAME_KEY = 'pharmacom_user_name';

export const getAccessToken = () => {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(ACCESS_KEY) || '';
};

export const clearSession = () => {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem('pharmacom_refresh_token');
  window.localStorage.removeItem('pharmacom_session_id');
  window.localStorage.removeItem(USER_ID_KEY);
  window.localStorage.removeItem('pharmacom_user_email');
  window.localStorage.removeItem(USER_NAME_KEY);
};

export const notifyUnauthorized = () => {
  clearSession();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pharmacom:unauthorized'));
  }
};

export const getCurrentUserId = () => {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(USER_ID_KEY) || '';
};

export const getCurrentUserName = () => {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(USER_NAME_KEY) || '';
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

const REFRESH_KEY = 'pharmacom_refresh_token';

let _isRefreshing = false;
let _refreshQueue: Array<(token: string | null) => void> = [];

const _processQueue = (token: string | null) => {
  _refreshQueue.forEach((cb) => cb(token));
  _refreshQueue = [];
};

const _doRefresh = async (): Promise<string | null> => {
  if (typeof window === 'undefined') return null;
  const refreshToken = window.localStorage.getItem(REFRESH_KEY);
  if (!refreshToken || !authWebsiteHost || !backendClientId) return null;

  try {
    const res = await fetch(`${authWebsiteHost}/users/refresh-token`, {
      method: 'POST',
      headers: { client_id: backendClientId, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const payload = Array.isArray(data?.payload) ? data.payload[0] : (data?.payload ?? data);
    const newAccess: string | undefined = payload?.access_token;
    const newRefresh: string | undefined = payload?.refresh_token;
    if (!newAccess) return null;
    window.localStorage.setItem(ACCESS_KEY, newAccess);
    if (newRefresh) window.localStorage.setItem(REFRESH_KEY, newRefresh);
    return newAccess;
  } catch {
    return null;
  }
};

export const fetchWithAuth = async (url: string, options: RequestInit = {}): Promise<Response> => {
  const response = await fetch(url, options);
  if (response.status !== 401) return response;

  if (typeof window === 'undefined' || !window.localStorage.getItem(REFRESH_KEY)) {
    notifyUnauthorized();
    return response;
  }

  if (_isRefreshing) {
    return new Promise<Response>((resolve) => {
      _refreshQueue.push((newToken) => {
        if (!newToken) { resolve(response); return; }
        const headers = new Headers(options.headers);
        headers.set('Authorization', `Bearer ${newToken}`);
        resolve(fetch(url, { ...options, headers }));
      });
    });
  }

  _isRefreshing = true;
  try {
    const newToken = await _doRefresh();
    _processQueue(newToken);
    if (!newToken) { notifyUnauthorized(); return response; }
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${newToken}`);
    return fetch(url, { ...options, headers });
  } catch {
    _processQueue(null);
    notifyUnauthorized();
    return response;
  } finally {
    _isRefreshing = false;
  }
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
