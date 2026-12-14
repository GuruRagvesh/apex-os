// Pure rules of the Productivity page (no React), tested on their own: which
// view a URL hash opens, the query string, and how minutes are written
// (rounded only here, for display; null is "—", never 0).
import { DASH, IN } from '../tickets/tickets-query';
import { hm } from '../workday/workday-query';
import type { GapKind, GapRow } from './productivity-types';

// ── views ────────────────────────────────────────────────────────────────────
/** The design's hashes are the server's view names. */
export const PRODUCTIVITY_VIEWS = ['coverage', 'gaps', 'people'] as const;
export type ProductivityServerView = (typeof PRODUCTIVITY_VIEWS)[number];

/** '#gaps' -> 'gaps'. Anything unknown opens Work coverage. */
export function viewFromHash(hash: string): ProductivityServerView {
  const h = hash.replace(/^#/, '');
  return (PRODUCTIVITY_VIEWS as readonly string[]).includes(h) ? (h as ProductivityServerView) : 'coverage';
}

// ── query string ─────────────────────────────────────────────────────────────
export interface ProductivityUiQuery {
  from: string;
  to: string;
  departmentId: string;
  q: string;
}

export const EMPTY_PRODUCTIVITY_QUERY: ProductivityUiQuery = { from: '', to: '', departmentId: '', q: '' };

/** Recording gaps: the tile picked and the page. */
export interface GapsPick {
  kind: GapKind | 'all';
  page: number;
}

/** Only the parameters that are set, trimmed, in a fixed order (the server fills in the rest). */
export function productivityParams(query: Partial<ProductivityUiQuery>, gaps?: GapsPick): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['from', 'to', 'departmentId', 'q'] as const) {
    const v = query[k];
    if (typeof v === 'string' && v.trim() !== '') out[k] = v.trim();
  }
  if (gaps && gaps.kind !== 'all') out.kind = gaps.kind;
  if (gaps && gaps.page > 1) out.page = String(gaps.page);
  return out;
}

// ── numbers ─────────────────────────────────────────────────────────────────
/** Minutes as whole hours with Indian grouping ("1,017"), or "—". */
export function hoursOf(minutes: number | null | undefined): string {
  return minutes == null || Number.isNaN(minutes) ? DASH : IN(Math.round(minutes / 60));
}

/** A rate as a whole percent ("42%"), or "—" when there is no denominator. */
export function pct(value: number | null | undefined): string {
  return value == null || Number.isNaN(value) ? DASH : `${Math.round(value)}%`;
}

// ── labels ──────────────────────────────────────────────────────────────────
export const GAP_LABEL: Record<GapKind, string> = {
  noTicketWork: 'Workday, no ticket work',
  noWorkday: 'Ticket work, no workday',
  overlappingTimers: 'Overlapping timers',
  outsideWorkday: 'Ticket time outside the workday',
  autoClosed: 'Auto-closed workday',
  longTimer: 'Timer ran over 10 h',
};

/** The design's pill colour of each kind: grey for auto-closed, dark for overlap and no workday. */
export function gapTone(kind: GapKind): 'g' | 'd' | null {
  if (kind === 'autoClosed') return 'g';
  if (kind === 'overlappingTimers' || kind === 'noWorkday' || kind === 'longTimer') return 'd';
  return null;
}

/** The Detail column, as the design writes it. */
export function gapDetail(g: Pick<GapRow, 'kind' | 'minutes'>): string {
  switch (g.kind) {
    case 'noTicketWork':
      return `Workday ${hm(g.minutes)} · no ticket timer`;
    case 'noWorkday':
      return `Ticket timers ${hm(g.minutes)} · no workday recorded`;
    case 'overlappingTimers':
      return `Two timers ran together for ${hm(g.minutes)}`;
    case 'outsideWorkday':
      return `${hm(g.minutes)} of ticket time outside the workday`;
    case 'autoClosed':
      return 'Closed by the system · left out of coverage';
    case 'longTimer':
      return `One timer ran ${hm(g.minutes)} · over 10 hours`;
  }
}

/** What the row's link would open (the design's "Open workday" / "Open timers"). */
export const opensWorkday = (kind: GapKind) => kind === 'autoClosed' || kind === 'noTicketWork';
