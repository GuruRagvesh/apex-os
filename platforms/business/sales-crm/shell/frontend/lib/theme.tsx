"use client";

// Sales CRM — CRM-local theme provider
// Adapted from intern source (src/lib/theme.tsx). Same behavior (persisted preference, system-preference fallback, manual
// toggle) but scoped entirely differently:
//
// Intern's version writes data-theme on <html> and ships a blocking head script. Neither is usable here: this workspace
// must not touch Apex's root layout or theme. So the theme is applied as a data-salescrm-theme attribute on the
// .sales-crm-root wrapper only, never on document.documentElement/<html>/<body>.
//
// WP-20 S7: the theme lives in a tiny external store that React reads with useSyncExternalStore (no effect, no copy of it in
// component state). The SERVER snapshot is always "light", so the server-rendered HTML and React's first (hydrating) client
// render agree exactly and there is no hydration mismatch; React then switches to the real snapshot — the stored choice, or
// the system preference when nothing is stored — straight after hydration. A person with a saved dark preference may see
// one frame of light: the accepted, disclosed trade-off of not touching the root layout.
//
// TechnoEdge Green: the palette is chosen in Apex Settings → Display & theme, which sets html[data-palette="green"] (Apex owns
// that attribute; this file only reads it). The palette is a second external store: a MutationObserver on <html> and the storage
// event tell React when it changes, so the CRM follows a change at once, without a reload. Green is light-only: while it is on,
// the theme the CRM renders is light, and the person's own saved CRM light/dark choice is kept untouched for when Green is off.

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";

type Theme = "light" | "dark";
export type CrmPalette = "default" | "green";

interface ThemeContextValue {
  /** The theme the CRM renders: always light while the Green palette is on. */
  theme: Theme;
  /** The person's own saved CRM choice (or the system preference), whatever the palette. */
  savedTheme: Theme;
  /** "green" while Apex has html[data-palette="green"]; the Dark choice is unavailable then. */
  palette: CrmPalette;
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
}

const STORAGE_KEY = "salescrm-theme";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
  savedTheme: "light",
  palette: "default",
  toggleTheme: () => {},
  setTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

// ── The store ────────────────────────────────────────────────────────────────

const listeners = new Set<() => void>();
/** Used only when storage throws (private browsing and the like), so a choice still lasts for the page's life. */
let memoryTheme: Theme | null = null;

function readStoredTheme(): Theme | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    // localStorage can throw in some environments
  }
  return null;
}

/** The theme this browser wants right now: the saved choice, else the system preference, else light. */
export function getThemeSnapshot(): Theme {
  if (typeof window === "undefined") return "light";
  const chosen = readStoredTheme() ?? memoryTheme;
  if (chosen) return chosen;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** What the server renders, and what React uses for the hydrating render. */
export function getServerThemeSnapshot(): Theme {
  return "light";
}

export function subscribeToTheme(onChange: () => void): () => void {
  listeners.add(onChange);
  // Another tab changing the saved theme, and the system preference changing while nothing is saved.
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) onChange(); };
  window.addEventListener("storage", onStorage);
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  media?.addEventListener?.("change", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
    media?.removeEventListener?.("change", onChange);
  };
}

function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
    memoryTheme = null;
  } catch {
    memoryTheme = theme; // best-effort persistence, matching the rest of this workspace's stores
  }
  listeners.forEach((listener) => listener());
}

// ── The palette store (read-only: Apex Settings writes html[data-palette]) ──────────────────────────────────────────────

export const PALETTE_ATTRIBUTE = "data-palette";

/** The palette Apex has put on <html> right now. */
export function getPaletteSnapshot(): CrmPalette {
  if (typeof document === "undefined") return "default";
  return document.documentElement.getAttribute(PALETTE_ATTRIBUTE) === "green" ? "green" : "default";
}

/** What the server renders: no palette is known there. The CSS still follows html[data-palette] from the first paint. */
export function getServerPaletteSnapshot(): CrmPalette {
  return "default";
}

export function subscribeToPalette(onChange: () => void): () => void {
  const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(onChange);
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: [PALETTE_ATTRIBUTE] });
  // Another tab saving a palette: re-read (the attribute decides; Apex re-applies it when its own pages load).
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key.endsWith(":palette")) onChange(); };
  window.addEventListener("storage", onStorage);
  return () => {
    observer?.disconnect();
    window.removeEventListener("storage", onStorage);
  };
}

/** `lightOnly`: inside Apex there is no day/night button (owner, 17 Dec 2026), so a dark choice saved earlier, or a dark system, must not
 *  leave the CRM dark with no way back. The saved choice itself is kept. */
export function ThemeProvider({ children, lightOnly = false }: { children: React.ReactNode; lightOnly?: boolean }) {
  const savedTheme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);
  const palette = useSyncExternalStore(subscribeToPalette, getPaletteSnapshot, getServerPaletteSnapshot);
  const theme: Theme = lightOnly || palette === "green" ? "light" : savedTheme;
  const setTheme = useCallback((next: Theme) => saveTheme(next), []);
  const toggleTheme = useCallback(() => saveTheme(savedTheme === "light" ? "dark" : "light"), [savedTheme]);
  const value = useMemo(() => ({ theme, savedTheme, palette, toggleTheme, setTheme }), [theme, savedTheme, palette, toggleTheme, setTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
