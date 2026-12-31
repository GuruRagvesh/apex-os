export type AppearanceKey = 'theme' | 'theme-choice' | 'accent' | 'palette' | 'font-size' | 'compact' | 'contrast' | 'motion' | 'sidebar-density'
  | 'day-night' | 'widget-appearance' | 'widget-appearance-unsaved' | 'widget-layout';

/**
 * The theme for anyone who has not picked one themselves. TechnoEdge Light for everyone
 * (owner, 2026-11-29): the dark theme is not finished, so the company-wide theme setting
 * is kept but not applied until it is. A person's own choice in Settings still wins.
 */
export const DEFAULT_THEME = 'technoedge-light' as const;

/**
 * TechnoEdge Green (owner, 2026-12-04): a separate selectable theme. It is the light theme with
 * a green and black colour set (DESIGN.md font, sizes and spacing stay), so it keeps
 * data-theme="technoedge-light" and adds data-palette="green" for the colour overrides.
 */
export const GREEN_THEME = 'technoedge-green' as const;

/**
 * Only two themes (owner, 8 Dec 2026): TechnoEdge Green (the default) and TechnoEdge Blue (id
 * 'technoedge-light', kept so saved choices still work). Dark and Follow device were removed, so
 * anything other than a saved Blue choice — nothing saved, an old Dark or Follow device — is Green.
 */
/**
 * Where a person's theme choice is kept (owner, 8 Dec 2026). Choices saved before Green became the
 * default sit under the old 'theme' key: mostly TechnoEdge Light (now Blue) saved automatically while it
 * was the default, so they are ignored and everyone starts on Green. A Blue picked in Settings from now
 * on is saved here and kept. The pre-paint script in app/layout.tsx reads the same key.
 */
export const THEME_CHOICE_KEY = 'theme-choice' as const;

export function normalizeThemeChoice(preference: string | null | undefined): 'technoedge-light' | typeof GREEN_THEME {
  return preference === 'technoedge-light' ? 'technoedge-light' : GREEN_THEME;
}

export function applyPalette(preference: string | null): void {
  if (typeof document === 'undefined') return;
  if (preference === GREEN_THEME) document.documentElement.setAttribute('data-palette', 'green');
  else document.documentElement.removeAttribute('data-palette');
}

// Both remaining themes sit on the light base (Green adds data-palette="green"); the dark base is no
// longer offered (owner, 8 Dec 2026), so this is always technoedge-light.
export function resolveTheme(_preference: string | null): 'technoedge-light' | 'john-wick-dark' {
  return 'technoedge-light';
}

/**
 * The colour palette on top of the theme (from staging). 'green' is TechnoEdge Green: a light-only palette that sets
 * html[data-palette="green"] and forces the light theme while it is on. 'default' removes the attribute.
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

/**
 * Day or Night (owner, 28 Dec 2026), on top of the chosen theme: Day is the theme as it always was, Night is its
 * black version. Night sets html[data-mode="night"]; app/night.css holds the colours and the pages and themes that
 * have them. The pre-paint script in app/layout.tsx reads the same key.
 */
export type DayNight = 'day' | 'night';

export function readDayNight(userId: string | null | undefined): DayNight {
  return readAppearancePreference(userId, 'day-night') === 'night' ? 'night' : 'day';
}

export function writeDayNight(userId: string | null | undefined, mode: DayNight): void {
  writeAppearancePreference(userId, 'day-night', mode);
}

export function applyDayNight(mode: DayNight): void {
  if (typeof document === 'undefined') return;
  if (mode === 'night') document.documentElement.setAttribute('data-mode', 'night');
  else document.documentElement.removeAttribute('data-mode');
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

/** Accent colour picker hidden (owner, 10 Dec 2026): it only showed on pages not yet redesigned.
 *  Everyone gets the default accent; saved choices are kept and come back if this is turned on. */
export const ACCENT_PICKER_ENABLED = false;
export const DEFAULT_ACCENT = 'royal-blue';

export function applyAppearanceForUser(userId: string | null | undefined): void {
  if (typeof document === 'undefined' || typeof localStorage === 'undefined') return;
  const theme = normalizeThemeChoice(readAppearancePreference(userId, THEME_CHOICE_KEY));
  const accent = ACCENT_PICKER_ENABLED ? (readAppearancePreference(userId, 'accent') || localStorage.getItem('apex-company-accent')) : DEFAULT_ACCENT;
  document.documentElement.setAttribute('data-theme', resolveTheme(theme));
  applyPalette(theme);
  document.documentElement.setAttribute('data-accent',
    ['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'].includes(accent || '') ? accent! : 'royal-blue');
  applyDisplayPreferences(userId);
}
