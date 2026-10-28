import { useEffect, useState } from 'react';
import { queryClient } from '@/lib/queryClient';

const ACCESS_KEY = 'pharmacom_access_token';
const REFRESH_KEY = 'pharmacom_refresh_token';
const SESSION_KEY = 'pharmacom_session_id';
const USER_KEY = 'pharmacom_user_id';
const USER_EMAIL_KEY = 'pharmacom_user_email';
const USER_NAME_KEY = 'pharmacom_user_name';

const readTokens = () => {
  if (typeof window === 'undefined') {
    return {
      access: null,
      refresh: null,
      session: null,
      user: null,
      userEmail: null,
      userName: null
    };
  }

  return {
    access: window.localStorage.getItem(ACCESS_KEY),
    refresh: window.localStorage.getItem(REFRESH_KEY),
    session: window.localStorage.getItem(SESSION_KEY),
    user: window.localStorage.getItem(USER_KEY),
    userEmail: window.localStorage.getItem(USER_EMAIL_KEY),
    userName: window.localStorage.getItem(USER_NAME_KEY)
  };
};

export const useAuth = () => {
  const [tokens, setTokens] = useState(readTokens);

  useEffect(() => {
    const handler = () => {
      setTokens(readTokens());
    };

    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  const isAuthenticated = Boolean(tokens.access);

  const clear = () => {
    if (typeof window === 'undefined') return;

    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
    window.localStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem(USER_KEY);
    window.localStorage.removeItem(USER_EMAIL_KEY);
    window.localStorage.removeItem(USER_NAME_KEY);
    // Logout: descarta os dados em cache para o próximo usuário não vê-los.
    queryClient.clear();
    setTokens(readTokens());
  };

  const sync = () => setTokens(readTokens());

  return { isAuthenticated, tokens, clear, sync };
};
