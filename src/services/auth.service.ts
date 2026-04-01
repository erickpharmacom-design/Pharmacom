import { mockLogin, mockLogout } from '@/mocks/auth';

export interface LoginResult {
  success: boolean;
  message: string;
  session_id?: string;
  user_id?: string;
  access_token?: string;
  refresh_token?: string;
  expires_at?: string;
}

export interface LogoutResult {
  success: boolean;
  message: string;
}

const getEnv = (key: string) => import.meta.env[key as keyof ImportMetaEnv] as string | undefined;
const parseBooleanEnv = (value?: string) => String(value || '').toLowerCase() === 'true';

const backendHost = getEnv('VITE_BACKEND_HOST') || getEnv('BACKEND_HOST');
const backendClientId = getEnv('VITE_BACKEND_CLIENT_ID') || getEnv('BACKEND_CLIENT_ID');
const forceMockAuth = parseBooleanEnv(getEnv('VITE_USE_AUTH_MOCK'));
const shouldUseMockAuth = forceMockAuth || !backendHost || !backendClientId;

if (!shouldUseMockAuth && !backendHost) {
  console.warn('BACKEND_HOST/VITE_BACKEND_HOST is not defined');
}
if (!shouldUseMockAuth && !backendClientId) {
  console.warn('BACKEND_CLIENT_ID/VITE_BACKEND_CLIENT_ID is not defined');
}
if (shouldUseMockAuth) {
  console.info('Auth mock enabled: using local mocked login/logout.');
}

export async function login(email: string, password: string): Promise<LoginResult> {
  if (shouldUseMockAuth) {
    return mockLogin(email, password);
  }

  const response = await fetch(`${backendHost!.replace(/\/$/, '')}/users/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId!
    },
    body: JSON.stringify({ email, password })
  });

  const data = await response.json();
  if (!response.ok || data?.success === false) {
    throw new Error(data?.message || 'Login invalido.');
  }

  const payload = Array.isArray(data?.payload) ? data.payload[0] : data?.payload;

  return {
    success: Boolean(payload?.success ?? data?.success),
    message: payload?.message || data?.message || 'login successful',
    session_id: payload?.session_id,
    user_id: payload?.user_id,
    access_token: payload?.access_token,
    refresh_token: payload?.refresh_token,
    expires_at: payload?.expires_at
  };
}

export async function logout(accessToken: string): Promise<LogoutResult> {
  if (shouldUseMockAuth) {
    return mockLogout();
  }

  const response = await fetch(`${backendHost!.replace(/\/$/, '')}/users/logout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId!,
      Authorization: `Bearer ${accessToken}`
    },
    body: JSON.stringify({ access_token: accessToken })
  });

  const data = await response.json();
  if (!response.ok || data?.success === false) {
    throw new Error(data?.message || 'Falha ao realizar logout.');
  }

  return {
    success: Boolean(data?.success),
    message: data?.message || 'Logout realizado com sucesso.'
  };
}
