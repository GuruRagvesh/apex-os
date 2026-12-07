export type AppearanceKey = 'theme' | 'accent' | 'palette' | 'font-size' | 'compact' | 'contrast' | 'motion' | 'sidebar-density'
  | 'widget-appearance' | 'widget-appearance-unsaved' | 'widget-layout';

export function resolveTheme(preference: string | null): 'technoedge-light' | 'john-wick-dark' {
  if (preference === 'system' && typeof window !== 'undefined') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'john-wick-dark' : 'technoedge-light';
  }
  return preference === 'john-wick-dark' ? 'john-wick-dark' : 'technoedge-light';
}

/**
 * The colour palette on top of the theme. 'green' is TechnoEdge Green: a light-only palette that sets
 * html[data-palette="green"] and forces the light theme while it is on. Screens that have a Green version (the Sales CRM)
 * follow the attribute; every other screen keeps its current look. 'default' removes the attribute.
 */
export type PaletteId = 'default' | 'green';

export function resolvePalette(preference: string | null | undefined): PaletteId {
  return preference === 'green' ? 'green' : 'default';
}

/** Sets or removes html[data-palette]. Green is light-only, so it also forces the light theme. */
export function applyPaletteAttribute(palette: PaletteId): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (palette === 'green') {
    root.setAttribute('data-palette', 'green');
    root.setAttribute('data-theme', 'technoedge-light');
  } else {
    root.removeAttribute('data-palette');
  }
}

export function appearancePreferenceKey(userId: string | null | undefined, key: AppearanceKey): string | null {
  return userId ? `apex-appearance:${userId}:${key}` : null;
}

export function readAppearancePreference(userId: string | null | undefined, key: AppearanceKey): string | null {
  const storageKey = appearancePreferenceKey(userId, key);
  return storageKey && typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : null;
}

export function writeAppearancePreference(userId: string | null | undefined, key: AppearanceKey, value: string): void {
  const storageKey = appearancePreferenceKey(userId, key);
  if (storageKey && typeof localStorage !== 'undefined') localStorage.setItem(storageKey, value);
}

export function clearAppearancePreference(userId: string | null | undefined, key: AppearanceKey): void {
  const storageKey = appearancePreferenceKey(userId, key);
  if (storageKey && typeof localStorage !== 'undefined') localStorage.removeItem(storageKey);
}

export function applyDisplayPreferences(userId: string | null | undefined): void {
  if (typeof document === 'undefined') return;
  const fontSize = readAppearancePreference(userId, 'font-size');
  document.documentElement.setAttribute('data-font-size',
    fontSize === 'small' || fontSize === 'large' ? fontSize : 'medium');
  document.documentElement.setAttribute('data-compact',
    readAppearancePreference(userId, 'compact') === 'true' ? 'true' : 'false');
  document.documentElement.setAttribute('data-contrast',
    readAppearancePreference(userId, 'contrast') === 'more' ? 'more' : 'normal');
  document.documentElement.setAttribute('data-motion',
    readAppearancePreference(userId, 'motion') === 'reduce' ? 'reduce' : 'normal');
  document.documentElement.setAttribute('data-sidebar-density',
    readAppearancePreference(userId, 'sidebar-density') === 'compact' ? 'compact' : 'comfortable');
}

export function applyAppearanceForUser(userId: string | null | undefined): void {
  if (typeof document === 'undefined' || typeof localStorage === 'undefined') return;
  const theme = readAppearancePreference(userId, 'theme') || localStorage.getItem('apex-company-theme');
  const accent = readAppearancePreference(userId, 'accent') || localStorage.getItem('apex-company-accent');
  document.documentElement.setAttribute('data-theme', resolveTheme(theme));
  document.documentElement.setAttribute('data-accent',
    ['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'].includes(accent || '') ? accent! : 'royal-blue');
  // Personal only: company defaults stay Light/Dark, so there is no company palette to fall back to.
  applyPaletteAttribute(resolvePalette(readAppearancePreference(userId, 'palette')));
  applyDisplayPreferences(userId);
}
