import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

// A mesma chave e as mesmas cores são lidas pelo script em index.html (aplica antes de pintar).
export const THEME_STORAGE_KEY = 'pharmacom_theme';
const THEME_COLOR: Record<Theme, string> = { dark: '#070B11', light: '#F7F9FB' };
const CHANGE_EVENT = 'pharmacom:theme-change';

/** Tema salvo; sem escolha ainda, começa pelo tema do sistema (sem modo automático). */
export const readTheme = (): Theme => {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Sem armazenamento (modo privado): segue para o padrão.
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
};

export const applyTheme = (theme: Theme) => {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
};

/** Tema claro ou escuro, salvo neste navegador; toggle() alterna entre os dois. */
export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(readTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Mantém em sincronia os outros botões na tela (menu do desktop e "Mais" do celular) e outras abas.
  useEffect(() => {
    const sync = () => setThemeState(readTheme());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setTheme = useCallback((next: Theme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Sem armazenamento: vale só para esta sessão.
    }
    setThemeState(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const toggle = useCallback(() => setTheme(readTheme() === 'dark' ? 'light' : 'dark'), [setTheme]);

  return { theme, setTheme, toggle };
}
