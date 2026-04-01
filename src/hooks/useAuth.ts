import { useEffect, useState } from 'react';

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
    access: window.sessionStorage.getItem(ACCESS_KEY),
    refresh: window.sessionStorage.getItem(REFRESH_KEY),
    session: window.sessionStorage.getItem(SESSION_KEY),
    user: window.sessionStorage.getItem(USER_KEY),
    userEmail: window.sessionStorage.getItem(USER_EMAIL_KEY),
    userName: window.sessionStorage.getItem(USER_NAME_KEY)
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

    window.sessionStorage.removeItem(ACCESS_KEY);
    window.sessionStorage.removeItem(REFRESH_KEY);
    window.sessionStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(USER_KEY);
    window.sessionStorage.removeItem(USER_EMAIL_KEY);
    window.sessionStorage.removeItem(USER_NAME_KEY);
    setTokens(readTokens());
  };

  const sync = () => setTokens(readTokens());

  return { isAuthenticated, tokens, clear, sync };
};
