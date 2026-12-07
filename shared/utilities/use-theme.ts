'use client';

import { useEffect, useCallback, useState } from 'react';
import {
  applyPaletteAttribute,
  clearAppearancePreference,
  readAppearancePreference,
  resolvePalette,
  resolveTheme,
  writeAppearancePreference,
  type PaletteId,
} from './appearance-preferences';

export type ThemeId = 'technoedge-light' | 'john-wick-dark';
export type ThemeChoice = ThemeId | 'system';
export type { PaletteId } from './appearance-preferences';

export type AccentId = 'royal-blue' | 'emerald' | 'violet' | 'gold' | 'crimson' | 'slate';

/**
 * Puts the theme, accent and palette on <html>. TechnoEdge Green is light-only: while it is on, data-theme is always
 * technoedge-light whatever theme is passed, and data-palette="green" is set; any other palette removes the attribute.
 */
export function applyTheme(theme: ThemeId, accent: AccentId, palette: PaletteId = 'default') {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', palette === 'green' ? 'technoedge-light' : theme);
  document.documentElement.setAttribute('data-accent', accent);
  applyPaletteAttribute(palette);
}

function getStoredTheme(userId?: string | null): ThemeChoice {
  if (typeof localStorage === 'undefined') return 'technoedge-light';
  const stored = readAppearancePreference(userId, 'theme') || localStorage.getItem('apex-company-theme');
  return stored === 'john-wick-dark' || stored === 'system' ? stored : 'technoedge-light';
}

function getStoredAccent(userId?: string | null): AccentId {
  if (typeof localStorage === 'undefined') return 'royal-blue';
  const stored = readAppearancePreference(userId, 'accent') || localStorage.getItem('apex-company-accent');
  return (['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'] as (string | null)[]).includes(stored)
    ? stored as AccentId : 'royal-blue';
}

/** The person's own palette. There is no company palette: company defaults stay Light/Dark only. */
function getStoredPalette(userId?: string | null): PaletteId {
  if (typeof localStorage === 'undefined') return 'default';
  return resolvePalette(readAppearancePreference(userId, 'palette'));
}

export function useTheme(userId?: string | null) {
  const [theme, setThemeState] = useState<ThemeChoice>('technoedge-light');
  const [accent, setAccentState] = useState<AccentId>('royal-blue');
  const [palette, setPaletteState] = useState<PaletteId>('default');

  useEffect(() => {
    const t = getStoredTheme(userId);
    const a = getStoredAccent(userId);
    const p = getStoredPalette(userId);
    setThemeState(t);
    setAccentState(a);
    setPaletteState(p);
    applyTheme(resolveTheme(t), a, p);
  }, [userId]);

  useEffect(() => {
    if (theme !== 'system' || palette === 'green') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => applyTheme(resolveTheme('system'), getStoredAccent(userId), getStoredPalette(userId));
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [palette, theme, userId]);

  /** Choosing Light, Dark or Follow device clears the palette (Green has no dark version). */
  const setTheme = useCallback((t: ThemeChoice) => {
    writeAppearancePreference(userId, 'theme', t);
    clearAppearancePreference(userId, 'palette');
    setThemeState(t);
    setPaletteState('default');
    applyTheme(resolveTheme(t), getStoredAccent(userId), 'default');
  }, [userId]);

  /** Green also saves the light theme, so a device-theme change can never turn the page dark underneath it. */
  const setPalette = useCallback((p: PaletteId) => {
    if (p === 'green') {
      writeAppearancePreference(userId, 'palette', 'green');
      writeAppearancePreference(userId, 'theme', 'technoedge-light');
      setThemeState('technoedge-light');
    } else {
      clearAppearancePreference(userId, 'palette');
    }
    setPaletteState(p);
    applyTheme(resolveTheme(getStoredTheme(userId)), getStoredAccent(userId), p);
  }, [userId]);

  const setAccent = useCallback((a: AccentId) => {
    writeAppearancePreference(userId, 'accent', a);
    setAccentState(a);
    applyTheme(resolveTheme(getStoredTheme(userId)), a, getStoredPalette(userId));
  }, [userId]);

  const setCompanyDefaults = useCallback((t: ThemeId, a: AccentId) => {
    localStorage.setItem('apex-company-theme', t);
    localStorage.setItem('apex-company-accent', a);
    const effectiveTheme = getStoredTheme(userId);
    const effectiveAccent = getStoredAccent(userId);
    const effectivePalette = getStoredPalette(userId);
    setThemeState(effectiveTheme);
    setAccentState(effectiveAccent);
    setPaletteState(effectivePalette);
    applyTheme(resolveTheme(effectiveTheme), effectiveAccent, effectivePalette);
  }, [userId]);

  const resetToCompanyDefaults = useCallback(() => {
    clearAppearancePreference(userId, 'theme');
    clearAppearancePreference(userId, 'accent');
    clearAppearancePreference(userId, 'palette');
    const t = localStorage.getItem('apex-company-theme') === 'john-wick-dark' ? 'john-wick-dark' : 'technoedge-light';
    const storedAccent = localStorage.getItem('apex-company-accent');
    const a = (['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'] as (string | null)[]).includes(storedAccent)
      ? storedAccent as AccentId : 'royal-blue';
    setThemeState(t);
    setAccentState(a);
    setPaletteState('default');
    applyTheme(t, a, 'default');
  }, [userId]);

  return { theme, accent, palette, setTheme, setAccent, setPalette, setCompanyDefaults, resetToCompanyDefaults };
}
