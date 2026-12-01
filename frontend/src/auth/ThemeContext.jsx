import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { authApi } from '../api/client';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'theme';
const VALID = new Set(['light', 'dark', 'system']);
const safeHex = (value) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : null;
const tint = (hex, amount) => `#${hex.slice(1).match(/../g).map((channel) => Math.round(parseInt(channel, 16) + (255 - parseInt(channel, 16)) * amount).toString(16).padStart(2, '0')).join('')}`;

function ThemeBridge({ children }) {
  const { user, branding } = useAuth();
  const [preference, setPreferenceState] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return VALID.has(saved) ? saved : 'light';
  });
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches || false);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const update = () => setSystemDark(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (user?.themePreference && VALID.has(user.themePreference)) setPreferenceState(user.themePreference);
  }, [user?.id, user?.themePreference]);

  const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    localStorage.setItem(STORAGE_KEY, preference);
    const palette = branding?.brandPalette;
    const primary = safeHex(palette?.primary);
    const accent = safeHex(palette?.accent);
    if (user?.organizationId && primary && accent) {
      root.style.setProperty('--accent', theme === 'dark' ? tint(primary, 0.55) : primary);
      root.style.setProperty('--accent-strong', theme === 'dark' ? tint(primary, 0.68) : primary);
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
  }, [theme, preference, user?.organizationId, branding?.brandPalette]);

  const setPreference = (next) => {
    if (!VALID.has(next)) return;
    setPreferenceState(next);
    if (user) authApi.updateThemePreference(next).catch(() => {});
  };
  const value = useMemo(() => ({ theme, preference, setPreference, toggle: () => setPreference(theme === 'dark' ? 'light' : 'dark') }), [theme, preference, user?.id]);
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
