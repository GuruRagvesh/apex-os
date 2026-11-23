'use client';

// InsightsShell: page background and the dashboard switcher beside the page.
// Used once, by app/(dashboard)/insights/layout.tsx. The side column is hidden
// when the switcher shows nothing (every switch off, e.g. on /insights/switches).
import type { ReactNode } from 'react';
import { DashboardSwitcher } from './dashboard-switcher';
import { NB, NB_GAP } from './tokens';

export function InsightsShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[1600px] rounded-[20px] p-3 sm:p-4" style={{ background: NB.pageBg, color: NB.text }}>
      <div className="flex flex-col lg:flex-row" style={{ gap: NB_GAP * 1.5 }}>
        <aside className="lg:w-[208px] lg:shrink-0 empty:hidden">
          <DashboardSwitcher />
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
