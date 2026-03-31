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

const backendHost = getEnv('VITE_BACKEND_HOST') || getEnv('BACKEND_HOST');
const backendClientId = getEnv('VITE_BACKEND_CLIENT_ID') || getEnv('BACKEND_CLIENT_ID');

if (!backendHost) {
  console.warn('BACKEND_HOST/VITE_BACKEND_HOST is not defined');
}
if (!backendClientId) {
  console.warn('BACKEND_CLIENT_ID/VITE_BACKEND_CLIENT_ID is not defined');
}

export async function login(email: string, password: string): Promise<LoginResult> {
  if (!backendHost || !backendClientId) {
    throw new Error('Configuração ausente: defina BACKEND_HOST e BACKEND_CLIENT_ID no .env');
  }

  const response = await fetch(`${backendHost.replace(/\/$/, '')}/users/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId
    },
    body: JSON.stringify({ email, password })
  });

  const data = await response.json();

  if (!response.ok || data?.success === false) {
    throw new Error(data?.message || 'Login inválido.');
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
  if (!backendHost || !backendClientId) {
    throw new Error('Configuração ausente: defina BACKEND_HOST e BACKEND_CLIENT_ID no .env');
  }

  const response = await fetch(`${backendHost.replace(/\/$/, '')}/users/logout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      client_id: backendClientId,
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
