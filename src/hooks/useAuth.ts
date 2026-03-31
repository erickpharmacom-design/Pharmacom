import { useEffect, useMemo, useState } from 'react';

const ACCESS_KEY = 'pharmacom_access_token';
const REFRESH_KEY = 'pharmacom_refresh_token';
const SESSION_KEY = 'pharmacom_session_id';
const USER_KEY = 'pharmacom_user_id';

export const useAuth = () => {
  const [tokens, setTokens] = useState(() => ({
    access: localStorage.getItem(ACCESS_KEY),
    refresh: localStorage.getItem(REFRESH_KEY),
    session: localStorage.getItem(SESSION_KEY),
    user: localStorage.getItem(USER_KEY)
  }));

  useEffect(() => {
    const handler = () => {
      setTokens({
        access: localStorage.getItem(ACCESS_KEY),
        refresh: localStorage.getItem(REFRESH_KEY),
        session: localStorage.getItem(SESSION_KEY),
        user: localStorage.getItem(USER_KEY)
      });
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, []);

  const isAuthenticated = Boolean(tokens.access);

  const clear = () => {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(USER_KEY);
  };

  const sync = () => setTokens({
    access: localStorage.getItem(ACCESS_KEY),
    refresh: localStorage.getItem(REFRESH_KEY),
    session: localStorage.getItem(SESSION_KEY),
    user: localStorage.getItem(USER_KEY)
  });

  return { isAuthenticated, tokens, clear, sync };
};
