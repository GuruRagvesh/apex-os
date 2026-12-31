'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { applyDayNight, readDayNight, writeDayNight, type DayNight } from '@apex/shared-utilities/appearance-preferences';

/**
 * Pages that have night colours (app/night.css): Home, Tickets (the list, New ticket and one ticket), the Kanban
 * board, Projects (the list and one project), My Attendance, Leave, Request to HR and the Calendar (owner, 28 to 30 Dec 2026). Add a page's path here when its night colours are ready.
 */
export function hasNightColours(pathname: string): boolean {
  // My Attendance only: /attendance/admin, /payroll, /reviews and /import have no night colours yet.
  if (pathname === '/attendance') return true;
  return ['/dashboard', '/tickets', '/kanban', '/projects', '/leave', '/my-assets', '/calendar'].some((page) => pathname === page || pathname.startsWith(`${page}/`));
}

/** The class app/night.css looks for. Night colours show only on a page that contains it. */
export const NIGHT_SCOPE = 'apex-night-scope';

const OPTIONS = [
  { id: 'day', label: 'Day', icon: Sun },
  { id: 'night', label: 'Night', icon: Moon },
] as const;

/**
 * Day / Night switch in the top bar. Day = the person's own theme as it always was; Night = its black version.
 * Kept for each person on this browser. Hidden by app/night.css in a theme with no night colours yet (Blue).
 */
export function DayNightToggle({ userId }: { userId?: string | null }) {
  const [mode, setMode] = useState<DayNight>('day');

  useEffect(() => {
    const saved = readDayNight(userId);
    setMode(saved);
    applyDayNight(saved);
  }, [userId]);

  const choose = (next: DayNight) => {
    setMode(next);
    applyDayNight(next);
    writeDayNight(userId, next);
  };

  return (
    <div role="group" aria-label="Day or night" className={`${NIGHT_SCOPE} apex-day-night`}>
      {OPTIONS.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" title={label} aria-label={label} aria-pressed={mode === id} onClick={() => choose(id)}>
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
