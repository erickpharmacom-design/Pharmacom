import type { LoginResult, LogoutResult } from '@/services/auth.service';

const MOCK_AUTH_DELAY_MS = 350;
const MOCK_ACCESS_TTL_MS = 8 * 60 * 60 * 1000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const createMockToken = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;

export async function mockLogin(email: string, password: string): Promise<LoginResult> {
  await sleep(MOCK_AUTH_DELAY_MS);

  if (!email.trim() || !password.trim()) {
    throw new Error('Preencha e-mail e senha.');
  }

  return {
    success: true,
    message: 'Login mock realizado com sucesso.',
    session_id: createMockToken('session'),
    user_id: 'mock-user-001',
    access_token: createMockToken('access'),
    refresh_token: createMockToken('refresh'),
    expires_at: new Date(Date.now() + MOCK_ACCESS_TTL_MS).toISOString()
  };
}

export async function mockLogout(): Promise<LogoutResult> {
  await sleep(180);

  return {
    success: true,
    message: 'Logout mock realizado com sucesso.'
  };
}
