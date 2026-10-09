import { useCallback, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

// A mesma chave e as mesmas cores são lidas pelo script em index.html (aplica antes de pintar).
export const THEME_STORAGE_KEY = 'pharmacom_theme';
const THEME_COLOR: Record<ResolvedTheme, string> = { dark: '#070B11', light: '#F7F9FB' };
const CHANGE_EVENT = 'pharmacom:theme-change';
const DARK_QUERY = '(prefers-color-scheme: dark)';

const isPreference = (value: unknown): value is ThemePreference =>
  value === 'light' || value === 'dark' || value === 'system';

export const readThemePreference = (): ThemePreference => {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
};

export const resolveTheme = (preference: ThemePreference): ResolvedTheme => {
  if (preference !== 'system') return preference;
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
};

export const applyTheme = (preference: ThemePreference) => {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[resolved]);
  return resolved;
};

/** Preferência de tema (claro, escuro ou automático pelo sistema), salva neste navegador. */
export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readThemePreference);
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(readThemePreference()));

  useEffect(() => {
    setResolved(applyTheme(preference));
    if (preference !== 'system') return;
    // Automático: acompanha a troca de tema do sistema com o app aberto.
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => setResolved(applyTheme('system'));
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preference]);

  // Mantém em sincronia outros seletores na tela (menu do desktop e do celular) e outras abas.
  useEffect(() => {
    const sync = () => setPreferenceState(readThemePreference());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Sem armazenamento (modo privado): vale só para esta sessão.
    }
    setPreferenceState(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { preference, resolved, setPreference };
}
