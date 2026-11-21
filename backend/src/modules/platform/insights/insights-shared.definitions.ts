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
