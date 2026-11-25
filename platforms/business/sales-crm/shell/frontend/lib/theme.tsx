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

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";

type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
}

const STORAGE_KEY = "salescrm-theme";

const ThemeContext = createContext<ThemeContextValue>({
  theme: "light",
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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);
  const setTheme = useCallback((next: Theme) => saveTheme(next), []);
  const toggleTheme = useCallback(() => saveTheme(theme === "light" ? "dark" : "light"), [theme]);
  const value = useMemo(() => ({ theme, toggleTheme, setTheme }), [theme, toggleTheme, setTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
