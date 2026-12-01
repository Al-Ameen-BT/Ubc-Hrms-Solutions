import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'theme';
const safeHex = (value) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : null;

function ThemeBridge({ children }) {
  const { user, branding } = useAuth();
  const theme = 'light';
  const preference = 'light';

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    localStorage.setItem(STORAGE_KEY, preference);
    const palette = branding?.brandPalette;
    const primary = safeHex(palette?.primary);
    const accent = safeHex(palette?.accent);
    if (user?.organizationId && primary && accent) {
      root.style.setProperty('--accent', primary);
      root.style.setProperty('--accent-strong', primary);
      root.style.setProperty('--brand-primary', primary);
      root.style.setProperty('--brand-accent', accent);
      root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accent} 12%, transparent)`);
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-strong');
      root.style.removeProperty('--brand-primary');
      root.style.removeProperty('--brand-accent');
      root.style.removeProperty('--accent-soft');
    }
  }, [user?.organizationId, branding?.brandPalette]);

  const value = useMemo(() => ({ theme, preference, setPreference: () => {}, toggle: () => {} }), []);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function ThemeProvider({ children }) {
  return <ThemeBridge>{children}</ThemeBridge>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
