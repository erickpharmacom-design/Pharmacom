import type { Writable } from 'node:stream';
import { buildApp } from '../src/app.js';
import type { AuthRepository, SessionTokens } from '../src/auth/auth.repository.js';

export const CLIENT_ID = 'test-client';
export const ORIGIN = 'http://localhost:5173';
export const HEADERS = { client_id: CLIENT_ID, 'content-type': 'application/json' };

export const SESSION: SessionTokens = {
  session_id: 'session-1',
  user_id: 'user-1',
  access_token: 'access-token-7f3a9c',
  refresh_token: 'refresh-token-b81e2d',
  expires_at: '2026-10-06T20:00:00.000Z',
};

export function makeRepo(overrides: Partial<AuthRepository> = {}): AuthRepository {
  return {
    login: async () => ({ ok: true, message: 'login successful', session: SESSION }),
    refresh: async () => SESSION,
    logout: async () => true,
    validate: async (token) => (token === SESSION.access_token ? { userId: SESSION.user_id, expiresAt: '2099-01-01T00:00:00.000Z' } : null),
    ping: async () => {},
    ...overrides,
  };
}

export function makeApp(repo: AuthRepository = makeRepo(), log?: { stream: Writable }) {
  return buildApp({ config: { allowedOrigins: [ORIGIN], clientId: CLIENT_ID }, repo, log });
}
