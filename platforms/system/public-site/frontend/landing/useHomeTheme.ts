'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { API_BASE_URL } from '@apex/shared-auth';
import { GREEN_THEME, THEME_CHOICE_KEY, normalizeThemeChoice, readAppearancePreference } from '@apex/shared-utilities';
import { DEFAULT_LANDING_THEME, type LandingTheme } from './theme';

/** The signed-in person's own saved theme, or null when signed out or nothing is picked. */
function readOwnTheme(): LandingTheme | null {
  try {
    // While developing, ?theme=green shows a theme without signing in.
    if (process.env.NODE_ENV === 'development') {
      const asked = new URLSearchParams(window.location.search).get('theme');
      if (asked === 'blue' || asked === 'green') return asked;
    }
    const state = JSON.parse(localStorage.getItem('apex-auth') || 'null')?.state;
    const choice = readAppearancePreference(state?.isAuthenticated ? state.user?.id : null, THEME_CHOICE_KEY);
    if (!choice) return null;
    return normalizeThemeChoice(choice) === GREEN_THEME ? 'green' : 'blue';
  } catch {
    return null;
  }
}

// Signing in or changing theme in another tab updates an open home page.
function subscribe(callback: () => void) {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
}

/**
 * Which theme the home page wears: the person's own choice, then the default a
 * super admin set, then green (also while loading, or if the request fails).
 */
export function useHomeTheme(): LandingTheme {
  const own = useSyncExternalStore(subscribe, readOwnTheme, () => null);
  const [siteDefault, setSiteDefault] = useState<LandingTheme>(DEFAULT_LANDING_THEME);

  useEffect(() => {
    if (own || readOwnTheme()) return;
    const controller = new AbortController();
    // Plain fetch, not the shared client: that one redirects to /login on a 401.
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/public/home-theme`, { signal: controller.signal });
        const theme = res.ok ? (await res.json())?.theme : null;
        if (theme === 'blue' || theme === 'green') setSiteDefault(theme);
      } catch {
        // Stays on the default theme.
      }
    })();
    return () => controller.abort();
  }, [own]);

  return own ?? siteDefault;
}
