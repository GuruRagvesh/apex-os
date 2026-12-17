'use client';

import { createContext, useContext, type CSSProperties, type ReactNode } from 'react';
import { useHomeTheme } from './useHomeTheme';
import { C, DEFAULT_LANDING_THEME, PALETTES, glowA, themeVars, type LandingTheme } from './theme';

const ThemeContext = createContext<LandingTheme>(DEFAULT_LANDING_THEME);

/** The active home page theme, for the few things that are not a colour (the avatar pictures). */
export const useLandingTheme = () => useContext(ThemeContext);

/** Two faint brand glows behind the hero. */
const GLOW = `radial-gradient(900px 600px at 85% 200px, ${glowA(0.06)}, transparent), radial-gradient(800px 600px at 0% 500px, ${glowA(0.05)}, transparent)`;

/** The page shell: picks the theme (pass one to fix it), and sets its palette. */
export function LandingThemeRoot({ theme: fixed, children }: { theme?: LandingTheme; children: ReactNode }) {
  const resolved = useHomeTheme();
  const theme = fixed ?? resolved;
  return (
    <ThemeContext.Provider value={theme}>
      <div
        data-landing-theme={theme}
        className="min-h-screen overflow-x-clip"
        style={{ ...themeVars(theme), backgroundColor: C.page, backgroundImage: GLOW, color: C.ink, colorScheme: theme === 'dark' ? 'dark' : undefined } as CSSProperties}
      >
        {/* body sits outside the palette variables, so it gets the colour itself */}
        <style>{`body, ::-webkit-scrollbar-track { background: ${PALETTES[theme].page}; }`}</style>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}
