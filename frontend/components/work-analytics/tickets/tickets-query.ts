// Pure rules of the Tickets page (no React), tested on their own: which view a
// URL hash opens, how numbers are written (null is "—", never 0), the date
// picker's ranges (financial year April–March) and the query string.
import { addMonths, quickRange, type QuickPick } from '@/components/hr-management/people/people-range';
import type { OpenStatus, TicketsOptions } from './tickets-types';

// ── views ────────────────────────────────────────────────────────────────────
/** The design's hashes, in the order of the view cards. */
export const TICKETS_HASHES = ['analytics', 'today', 'people', 'reviews'] as const;
export type TicketsHash = (typeof TICKETS_HASHES)[number];
export type TicketsServerView = 'analytics' | 'attention' | 'people' | 'reviews';

const HASH_TO_VIEW: Record<TicketsHash, TicketsServerView> = { analytics: 'analytics', today: 'attention', people: 'people', reviews: 'reviews' };

/** '#today' -> 'attention'. Anything unknown opens Ticket analytics. */
export function viewFromHash(hash: string): TicketsServerView {
  const h = hash.replace(/^#/, '');
  return (TICKETS_HASHES as readonly string[]).includes(h) ? HASH_TO_VIEW[h as TicketsHash] : 'analytics';
}

/** 'attention' -> 'today' (the hash kept in the URL, as in the design). */
export function hashForView(view: TicketsServerView): TicketsHash {
  return (Object.keys(HASH_TO_VIEW) as TicketsHash[]).find((h) => HASH_TO_VIEW[h] === view) ?? 'analytics';
}

// ── numbers ─────────────────────────────────────────────────────────────────
export const DASH = '—';

/** Indian digit grouping, rounded (the design's IN()). */
export const IN = (v: number) => Math.round(v).toLocaleString('en-IN');

/**
 * Hours for a bar or a cell: one decimal under 10 h, whole hours from 10 h
 * (owner, 15 Dec: never "0" next to "13m a workday").
 */
export const hr = (v: number) => (Math.abs(v) < 10 ? Math.round(v * 10) / 10 : Math.round(v));

/** Hours as text: "<0.1" for a little above 0, "3.4" under 10 h, "1,234" from 10 h. */
export const HRS = (v: number) => {
  if (v > 0 && v < 0.05) return '<0.1';
  return Math.abs(v) < 10 ? hr(v).toLocaleString('en-IN', { maximumFractionDigits: 1 }) : IN(v);
};

/** A server number as text: null or undefined is "—", never 0. */
export function dash(v: number | null | undefined, format: (n: number) => string = IN): string {
  return v == null || Number.isNaN(v) ? DASH : format(v);
}

/** A percent (0–100) as "34%", or "—". */
export const pct = (v: number | null | undefined) => dash(v, (n) => `${Math.round(n)}%`);

/** The app's status labels (Kanban lanes), not the design's. */
export const STATUS_LABEL: Record<OpenStatus, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', REVIEW: 'Under review' };

// ── months ───────────────────────────────────────────────────────────────────
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Chart axis label, as the design's mlab(): the year is shown on the first month and on every January. */
export function axisMonth(month: string, first: boolean): string {
  const m = Number(month.slice(5, 7));
  return MONTHS[m - 1] + (first || m === 1 ? ` ’${month.slice(2, 4)}` : '');
}

/** Tooltip label: "Nov 2026". */
export const longMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** First month of the financial year as a number (4 = April), from the server's options. */
export const fyStartMonthOf = (o: Pick<TicketsOptions, 'financialYearStart'>) => Number(o.financialYearStart.slice(5, 7)) || 4;

export type TicketsPreset = Exclude<QuickPick, 'custom'> | 'all';

/** The date picker's quick picks. "All time" starts at the first month with a ticket (or this month when there is none). */
export function presetRange(preset: TicketsPreset, o: Pick<TicketsOptions, 'currentMonth' | 'financialYearStart' | 'firstMonth'>): { from: string; to: string } {
  if (preset === 'all') return { from: o.firstMonth && o.firstMonth < o.currentMonth ? o.firstMonth : o.currentMonth, to: o.currentMonth };
  return quickRange(preset, o.currentMonth, fyStartMonthOf(o));
}

/** Number of months in a range, both ends counted. */
export const monthsIn = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

export { addMonths };

/** "30 Nov" for an ISO time, in the company time zone. */
export function dayMonth(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return DASH;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return DASH;
  try {
    return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(d);
  }
}

// ── query string ─────────────────────────────────────────────────────────────
export interface TicketsUiQuery {
  from: string;
  to: string;
  departmentId: string;
  workType: string;
  q: string;
  /** One person (user id), from Team "Open work" (?person= in the address). */
  personId: string;
}

export const EMPTY_QUERY: TicketsUiQuery = { from: '', to: '', departmentId: '', workType: '', q: '', personId: '' };

/** The ?person= of the address: Team "Open work" opens Tickets for that one person. */
export const personFromUrl = (search: string) => {
  const v = new URLSearchParams(search).get('person') ?? '';
  return /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : '';
};

/** Only the parameters that are set, trimmed, in a fixed order (the server fills in the rest). */
export function ticketsParams(query: Partial<TicketsUiQuery>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['from', 'to', 'departmentId', 'workType', 'q', 'personId'] as const) {
    const v = query[k];
    if (typeof v === 'string' && v.trim() !== '') out[k] = v.trim();
  }
  return out;
}
