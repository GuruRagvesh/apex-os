'use client';

import { useEffect, useCallback, useState } from 'react';
import { ACCENT_PICKER_ENABLED, DEFAULT_ACCENT, GREEN_THEME, THEME_CHOICE_KEY, normalizeThemeChoice, applyPalette, clearAppearancePreference, readAppearancePreference, resolveTheme, writeAppearancePreference } from './appearance-preferences';

export type ThemeId = 'technoedge-light' | 'john-wick-dark';
export type ThemeChoice = ThemeId | 'system' | typeof GREEN_THEME;

export type AccentId = 'royal-blue' | 'emerald' | 'violet' | 'gold' | 'crimson' | 'slate';

export function applyTheme(theme: ThemeId, accent: AccentId) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-accent', ACCENT_PICKER_ENABLED ? accent : DEFAULT_ACCENT);
}

function getStoredTheme(userId?: string | null): ThemeChoice {
  if (typeof localStorage === 'undefined') return GREEN_THEME;
  // No own choice → TechnoEdge Green, the default (owner, 8 Dec 2026). An old Dark / Follow device choice → Green.
  return normalizeThemeChoice(readAppearancePreference(userId, THEME_CHOICE_KEY));
}

function getStoredAccent(userId?: string | null): AccentId {
  if (typeof localStorage === 'undefined') return 'royal-blue';
  const stored = readAppearancePreference(userId, 'accent') || localStorage.getItem('apex-company-accent');
  return (['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'] as (string | null)[]).includes(stored)
    ? stored as AccentId : 'royal-blue';
}

export function useTheme(userId?: string | null) {
  const [theme, setThemeState] = useState<ThemeChoice>(GREEN_THEME);
  const [accent, setAccentState] = useState<AccentId>('royal-blue');

  useEffect(() => {
    const t = getStoredTheme(userId);
    const a = getStoredAccent(userId);
    setThemeState(t);
    setAccentState(a);
    applyTheme(resolveTheme(t), a);
    applyPalette(t);
  }, [userId]);

  const setTheme = useCallback((t: ThemeChoice) => {
    writeAppearancePreference(userId, THEME_CHOICE_KEY, t);
    setThemeState(t);
    applyTheme(resolveTheme(t), getStoredAccent(userId));
    applyPalette(t);
  }, [userId]);

  const setAccent = useCallback((a: AccentId) => {
    writeAppearancePreference(userId, 'accent', a);
    setAccentState(a);
    applyTheme(resolveTheme(getStoredTheme(userId)), a);
  }, [userId]);

  const setCompanyDefaults = useCallback((t: ThemeId, a: AccentId) => {
    localStorage.setItem('apex-company-theme', t);
    localStorage.setItem('apex-company-accent', a);
    const effectiveTheme = getStoredTheme(userId);
    const effectiveAccent = getStoredAccent(userId);
    setThemeState(effectiveTheme);
    setAccentState(effectiveAccent);
    applyTheme(resolveTheme(effectiveTheme), effectiveAccent);
    applyPalette(effectiveTheme);
  }, [userId]);

  const resetToCompanyDefaults = useCallback(() => {
    clearAppearancePreference(userId, THEME_CHOICE_KEY);
    clearAppearancePreference(userId, 'accent');
    const t: ThemeChoice = GREEN_THEME;
    const storedAccent = localStorage.getItem('apex-company-accent');
    const a = (['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'] as (string | null)[]).includes(storedAccent)
      ? storedAccent as AccentId : 'royal-blue';
    setThemeState(t);
    setAccentState(a);
    applyTheme(resolveTheme(t), a);
    applyPalette(t);
  }, [userId]);

  return { theme, accent, setTheme, setAccent, setCompanyDefaults, resetToCompanyDefaults };
}
