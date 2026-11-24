/**
 * Definitions shared by more than one insights dashboard. One copy only:
 * every dashboard imports these instead of repeating a number.
 */

/**
 * Long-running timers (owner request, 21 Nov 2026).
 *
 * Status: PROPOSED, awaiting owner approval.
 *
 * Ticket hours ("Elapsed Hours": ASSIGNEE ticket_time_logs rows with
 * countsAsWork = true, a running row counted to now) stay as they are. A
 * running timer (endedAt null) open for MORE than this many hours is
 * "long-running". On every dashboard that shows ticket hours, when the scope
 * holds at least one, the server flags the Total Hours KPI ("Needs
 * attention") and the sub-label reads "includes N long-running timers".
 * Exactly this many hours is not long-running; anything over it is.
 * Data Health's "Timers Over 10 Hours" uses the same number.
 */
export const LONG_RUNNING_TIMER_HOURS = 10;

/** True when a timer started at `startedAt` and still running at `now` is long-running. */
export function isLongRunningTimer(startedAt: Date, now: Date): boolean {
  return now.getTime() - startedAt.getTime() > LONG_RUNNING_TIMER_HOURS * 3_600_000;
}

/**
 * The Total Hours text every dashboard shows (Work and Output, Accounts and
 * Projects, Business Overview): whole minutes, seconds dropped (never rounded
 * up), "0m" left out. 0 → "0h", 60 → "0h 1m", 3600 → "1h", 3720 → "1h 2m".
 * One formatter, so the same seconds always read the same on every card.
 */
export function formatTrackedHours(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** The Total Hours sub-label when long-running timers are included, or null when there are none. */
export function longRunningTimersSubLabel(count: number): string | null {
  if (count <= 0) return null;
  return `includes ${count} long-running ${count === 1 ? 'timer' : 'timers'}`;
}

/**
 * Empty groups (owner decision, 21 Nov 2026). Rows whose grouping field is
 * empty are never dropped: they form their own group with this label, and
 * totals equal the sum of all groups including it.
 */
export const EMPTY_GROUP_LABEL = {
  project: 'No project',
  department: 'No department',
  type: 'No type',
  source: 'No source',
  owner: 'No owner',
  stage: 'No stage',
  status: 'No status',
} as const;

/**
 * Long-running timers inside a set of ticket-hour rows. Count only the rows
 * that make up the hours being shown (the period's rows), so the flag and the
 * number it sits under always describe the same timers.
 */
export function countLongRunningTimers(rows: Array<{ startedAt: Date; endedAt: Date | null }>, now: Date): number {
  return rows.reduce((n, r) => (r.endedAt == null && isLongRunningTimer(r.startedAt, now) ? n + 1 : n), 0);
}

/**
 * The one "No department" value for every dashboard's Department filter. It
 * only ever narrows: it adds "department is empty" on top of the reader's scope.
 */
export const NO_DEPARTMENT_FILTER = 'none';

/**
 * A share as a percentage with one decimal (201 of 2,000 -> 10.1), or null when
 * the whole is 0. The server sends this next to its flag, so a card never shows
 * a rounded number that seems to contradict the flag's rule.
 */
export function percentOf(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((part * 1000) / whole) / 10;
}
