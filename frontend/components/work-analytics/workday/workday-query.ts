// Pure rules of the Workday page (no React), tested on their own: which view a
// URL hash opens, the query string, and how numbers, days and times are
// written (null is "—", never 0).
import { DASH } from '../tickets/tickets-query';
import type { AutoCloseHow, NeedsReviewRow, WorkdayNow } from './workday-types';

// ── views ────────────────────────────────────────────────────────────────────
/** The design's hashes are the server's view names. */
export const WORKDAY_VIEWS = ['overview', 'attention', 'people'] as const;
export type WorkdayServerView = (typeof WORKDAY_VIEWS)[number];

/** '#people' -> 'people'. Anything unknown opens the overview. */
export function viewFromHash(hash: string): WorkdayServerView {
  const h = hash.replace(/^#/, '');
  return (WORKDAY_VIEWS as readonly string[]).includes(h) ? (h as WorkdayServerView) : 'overview';
}

// ── query string ─────────────────────────────────────────────────────────────
export interface WorkdayUiQuery {
  from: string;
  to: string;
  departmentId: string;
  q: string;
}

export const EMPTY_WORKDAY_QUERY: WorkdayUiQuery = { from: '', to: '', departmentId: '', q: '' };

/** Only the parameters that are set, trimmed, in a fixed order (the server fills in the rest). page: the auto-closed page, sent from page 2. */
export function workdayParams(query: Partial<WorkdayUiQuery>, page = 1): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['from', 'to', 'departmentId', 'q'] as const) {
    const v = query[k];
    if (typeof v === 'string' && v.trim() !== '') out[k] = v.trim();
  }
  if (page > 1) out.page = String(page);
  return out;
}

// ── numbers ─────────────────────────────────────────────────────────────────
/** Minutes as "8h 13m" (rounded to the minute first), or "—". */
export function hm(minutes: number | null | undefined): string {
  if (minutes == null || Number.isNaN(minutes)) return DASH;
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Chart values (the design's v3 rule): whole numbers with Indian grouping, decimals as they are. */
export const grp = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en-IN') : String(v));

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A company date 'yyyy-MM-dd' as "Sat 28 Nov". */
export function dayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return DASH;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${WEEKDAY[d.getUTCDay()]} ${m[3]} ${MONTH[d.getUTCMonth()]}`;
}

/** "09:41" for an ISO time, in the company time zone. */
export function clock(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  const opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  try {
    return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-GB', opts).format(d);
  }
}

/** Monday to Saturday always; Sunday only when someone worked on one. */
export function weekdaysShown<T extends { weekday: string; workdays: number }>(days: T[]): T[] {
  return days.filter((d) => d.weekday !== 'Sun' || d.workdays > 0);
}

// ── labels ──────────────────────────────────────────────────────────────────
export const NOW_LABEL: Record<WorkdayNow, string> = {
  WORKING: 'Working',
  IN_MEETING: 'In a meeting',
  ON_CALL: 'On a call',
  ON_BREAK: 'On a break',
  IDLE: 'Idle',
  LOGGED_OUT: 'Logged out',
  NO_WORKDAY_TODAY: 'No workday today',
};

export const NOW_COLOR: Record<WorkdayNow, string> = {
  WORKING: 'var(--s2)',
  IN_MEETING: 'var(--s1)',
  ON_CALL: 'var(--s3)',
  ON_BREAK: 'var(--s5)',
  IDLE: 'var(--s6)',
  LOGGED_OUT: 'var(--s4)',
  NO_WORKDAY_TODAY: '#C9CECB',
};

export const HOW_LABEL: Record<AutoCloseHow, string> = {
  midnightClose: 'Midnight close',
  inactivityLogout: 'Inactivity logout',
  companyStopTime: 'Company stop time',
  other: 'Closed by the system',
};

/** The Detail column of Needs review, as the design writes it. */
export function reviewDetail(r: NeedsReviewRow, timeZone?: string): string {
  switch (r.kind) {
    case 'openFromEarlierDay':
      return `Started ${clock(r.startedAt, timeZone)}, never ended · counts 0 hours until closed`;
    case 'over16Hours':
      return `${hm(r.minutes)} recorded · kept apart`;
    case 'endBeforeStart':
      return `Ended ${clock(r.endedAt, timeZone)}, before its start at ${clock(r.startedAt, timeZone)}`;
  }
}
