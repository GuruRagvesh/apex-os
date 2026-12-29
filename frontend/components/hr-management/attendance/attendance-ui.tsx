'use client';

// Small shared pieces of the Attendance tab. Styles: an element carries the
// People class and the Attendance class of the same name (cx), so the design's
// selectors port unchanged.
import p from '../people/people.module.css';
import a from './attendance.module.css';
import type { Agg } from './attendance-types';
import { tipText, useTip } from '../people/people-ui';

const P = p as Record<string, string>;
const A = a as Record<string, string>;

/** The People and Attendance classes for each design class name, joined. Falsy names are skipped. */
export function cx(...names: Array<string | false | null | undefined>): string {
  return names
    .filter((n): n is string => !!n)
    .map((n) => [P[n], A[n]].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ');
}

export const DASH = '—';
export const NOT_PROCESSED = 'No processed days yet';
export const NO_MATCH = 'No data for these filters';

/** Shows only the people who have left; hidden when the day or month has none. */
export function LeftButton({ count, on, onChange }: { count?: number; on?: boolean; onChange?: (on: boolean) => void }) {
  if (!onChange || (!count && !on)) return null;
  return (
    <button type="button" className={cx('btn', on && 'p')} aria-pressed={!!on} title={on ? 'Back to the people who work here' : 'Show the people who have left and worked then'} onClick={() => onChange(!on)}>
      Left · {count ?? 0}
    </button>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** 'yyyy-MM-dd' -> "02 Dec 2026". */
export const fullDate = (d: string) => `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** 'yyyy-MM-dd' -> "06 Oct". */
export const dayMonth = (d: string) => `${d.slice(8, 10)} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
/** 'yyyy-MM-dd' -> "Wed, 02 Dec 2026" (the design's en-GB weekday label). */
export const weekdayDate = (d: string) => `${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]}, ${fullDate(d)}`;
export const longWeekday = (d: string) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${d}T00:00:00Z`).getUTCDay()];

export function addDays(d: string, n: number): string {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** Minutes -> "8h 05m". */
// Round the total first: 539.6 min is 9h 00m, never 8h 60m.
export const hm = (m: number) => {
  const t = Math.round(m);
  return `${Math.floor(t / 60)}h ${String(t % 60).padStart(2, '0')}m`;
};
/** Indian grouping, as the design's IN(). */
export const IN = (v: number) => Math.round(v).toLocaleString('en-IN');
export const pct1 = (v: number) => `${v.toFixed(1)}%`;
/** 2 -> "2", 1.5 -> "1.5". */
export const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** Attendance %, the monthly report's: (days in + half days ÷ 2) ÷ eligible days (present, absent or half day). */
export const attP = (x: Pick<Agg, 'eligible' | 'inDays' | 'halfDays'>) => (x.eligible ? ((x.inDays + x.halfDays / 2) / x.eligible) * 100 : 0);
export const leaveDays = (x: Pick<Agg, 'paidLeave' | 'unpaidLeave' | 'unsettledLeave'>) => x.paidLeave + x.unpaidLeave + x.unsettledLeave;

/** Initials for the avatar circle. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** The design's empty box ("No data for these filters"), or "No processed days yet". */
export function Empty({ text, h = 150, wide = false }: { text: string; h?: number; wide?: boolean }) {
  return (
    <div className={cx('empty')} style={{ minHeight: h, ...(wide ? { gridColumn: '1 / -1' } : null) }}>
      {text}
    </div>
  );
}

/** The design's "nice" axis maximum. */
export function nice(v: number): number {
  if (v <= 0) return 1;
  const p10 = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p10;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p10;
}

/** Plain-language terms the design underlines with a dotted line. */
export const TERMS: Record<string, [string, string]> = {
  'Paid leave': ['Paid leave', 'Leave was asked for and approved. Salary is not cut.'],
  'Unpaid leave': ['Unpaid leave', 'Leave was asked for and approved, but unpaid. Salary is cut.'],
  'No-show': ['No-show', 'Did not come and had no approved leave. Salary is cut. Holidays and weekly offs are never counted.'],
};

/**
 * The design underlines these three words wherever they stand alone (legend
 * items, table headers, tile labels, status pills) and explains them on hover.
 * Returns the props for that element, or none when the text is not a term.
 */
export function useTermProps() {
  const tipProps = useTip();
  return (text: string, className?: string) => {
    const t = TERMS[text];
    if (!t) return { className };
    return { className: [className, cx('term')].filter(Boolean).join(' '), tabIndex: 0, ...tipProps(tipText(t[0], t[1])) };
  };
}
