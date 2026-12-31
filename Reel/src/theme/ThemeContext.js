import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getSettings, setSettings } from '../store/prefs';
import { resolveTheme } from './themes';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const [settings, setLocal] = useState(() => getSettings());

  useEffect(() => {
    const sync = () => setLocal(getSettings());
    window.addEventListener('reel-settings-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('reel-settings-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const patch = (next) => {
    const merged = setSettings(next);
    setLocal(merged);
    return merged;
  };

  const theme = useMemo(
    () => resolveTheme(settings.theme, settings.accent, settings),
    [settings],
  );

  const value = useMemo(
    () => ({ settings, patch, theme }),
    [settings, theme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('ThemeProvider missing');
  return ctx;
}
