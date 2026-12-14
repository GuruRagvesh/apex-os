'use client';

// Small shared pieces of the Productivity page. An element carries the People,
// Attendance, Tickets, Workday and Productivity classes of the same design name
// (px), so the design's selectors port unchanged and nothing is copied.
import p from './productivity.module.css';
import { wx } from '../workday/workday-ui';

const P = p as Record<string, string>;

/** wx() plus the Productivity module's class of each name. Falsy names are skipped. */
export function px(...names: Array<string | false | null | undefined>): string {
  return names
    .filter((n): n is string => !!n)
    .map((n) => [wx(n), P[n]].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ');
}
