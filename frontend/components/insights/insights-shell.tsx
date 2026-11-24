'use client';

// InsightsShell: page background and the dashboard switcher beside the page.
// Used once, by app/(dashboard)/insights/layout.tsx. The side column is hidden
// when the switcher shows nothing (every switch off, e.g. on /insights/switches).
// Every insights page (the switcher, all ten dashboards, the switches screen) gets
// NB_FONT here: digits with a plain zero, everything else in the app font. The global
// stylesheet sets every element to var(--font-sans), so the variable is redefined for
// this subtree only (SVG chart text included); the app-wide value is not changed.
import type { CSSProperties, ReactNode } from 'react';
import { DashboardSwitcher } from './dashboard-switcher';
import { NB, NB_DIGITS_FONT_FACES, NB_FONT, NB_GAP } from './tokens';

export function InsightsShell({ children }: { children: ReactNode }) {
  return (
    <div data-nb="insights-root" className="mx-auto w-full max-w-[1600px] rounded-[20px] p-3 sm:p-4" style={{ background: NB.pageBg, color: NB.text, fontFamily: NB_FONT, '--font-sans': NB_FONT } as CSSProperties}>
      {/* React hoists this into <head> once (href + precedence). */}
      <style href="nb-plain-digits" precedence="default">
        {NB_DIGITS_FONT_FACES}
      </style>
      <div className="flex flex-col lg:flex-row" style={{ gap: NB_GAP * 1.5 }}>
        <aside className="lg:w-[208px] lg:shrink-0 empty:hidden">
          <DashboardSwitcher />
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
