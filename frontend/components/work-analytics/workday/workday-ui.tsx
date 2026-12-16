'use client';

// Small shared pieces of the Workday page. An element carries the People,
// Attendance, Tickets and Workday classes of the same design name (wx), so the
// design's selectors port unchanged and nothing is copied.
import w from './workday.module.css';
import { initials, tx } from '../tickets/tickets-ui';

const W = w as Record<string, string>;

/** tx() plus the Workday module's class of each name. Falsy names are skipped. */
export function wx(...names: Array<string | false | null | undefined>): string {
  return names
    .filter((n): n is string => !!n)
    .map((n) => [tx(n), W[n]].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ');
}

/** The avatar circle with the name, and "Team lead" under it. */
export function Who({ name, lead }: { name: string; lead?: boolean }) {
  return (
    <div className={wx('who')}>
      <i>{initials(name)}</i>
      <span><b>{name}</b>{lead && <small>Team lead</small>}</span>
    </div>
  );
}
