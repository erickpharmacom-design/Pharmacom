import { useMemo } from 'react';

const ACCESS_KEY = 'pharmacom_access_token';
const REFRESH_KEY = 'pharmacom_refresh_token';
const SESSION_KEY = 'pharmacom_session_id';
const USER_KEY = 'pharmacom_user_id';

export const useAuth = () => {
  const tokens = useMemo(() => ({
    access: localStorage.getItem(ACCESS_KEY),
    refresh: localStorage.getItem(REFRESH_KEY),
    session: localStorage.getItem(SESSION_KEY),
    user: localStorage.getItem(USER_KEY)
  }), []);

  const isAuthenticated = Boolean(tokens.access);

  const clear = () => {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(USER_KEY);
  };

  return { isAuthenticated, tokens, clear };
};
