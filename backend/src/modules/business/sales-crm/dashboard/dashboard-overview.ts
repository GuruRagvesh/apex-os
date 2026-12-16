import { addDays, addMonths, startOfMonth, startOfWeek } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { ANALYTICS_STAGES } from '../analytics/analytics.constants';

/**
 * The main Dashboard section's retained blocks (2026-11-26): Today's Action Board, Lead Funnel, New Leads over time and Stage Changes
 * by Person. Pure rules only (no database, no clock of their own), so every boundary is unit-tested with a fixed clock.
 */

/** Every "today" and every chart bucket on the Dashboard is a calendar day in the workspace zone, whatever the server's zone is. */
export const DASHBOARD_TZ = 'Asia/Kolkata';

export const ACTION_CATEGORIES = ['calls', 'followups', 'meetings', 'requirements'] as const;
export type ActionCategory = (typeof ACTION_CATEGORIES)[number];

/** Lower-case, hyphens and underscores as spaces, single spaces, trimmed: "Follow-up Call" and "follow  up call" are the same type. */
export const normalizeLabel = (value: string | null | undefined) => (value ?? '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

const CALL_TYPES: ReadonlySet<string> = new Set(['call', 'first call', 'callback', 'call back', 'retry', 'follow up call']);
/** "Meeting Set" (Add Activity, 2026-12-11) saves a meeting follow-up: it is a meeting, never a call. */
const MEETING_TYPES: ReadonlySet<string> = new Set(['meeting', 'meetings', 'meeting set']);
const FOLLOWUP_TYPES: ReadonlySet<string> = new Set(['follow up', 'followup']);
const CLOSED_FOLLOWUP_STATUSES: ReadonlySet<string> = new Set(['completed', 'cancelled', 'canceled']);

/**
 * The one category a follow-up type belongs to, or null. Calls, meetings and generic follow-ups never overlap: a type is matched
 * exactly (after normalising), so "Follow-up Call" is a call and only "Follow-up" / "Follow up" is a generic follow-up. Free-text
 * types such as "Email" or "Level 1" belong to no category.
 */
export function followupCategory(type: string | null | undefined): Exclude<ActionCategory, 'requirements'> | null {
  const key = normalizeLabel(type);
  if (CALL_TYPES.has(key)) return 'calls';
  if (MEETING_TYPES.has(key)) return 'meetings';
  if (FOLLOWUP_TYPES.has(key)) return 'followups';
  return null;
}

export const isOpenFollowup = (status: string | null | undefined) => !CLOSED_FOLLOWUP_STATUSES.has(normalizeLabel(status));

/** [start, end) of the Asia/Kolkata calendar day that contains `now`: 00:00:00.000 to 23:59:59.999 local. */
export function kolkataToday(now: Date): { start: Date; end: Date } {
  const local = toZonedTime(now, DASHBOARD_TZ);
  const startLocal = new Date(local.getFullYear(), local.getMonth(), local.getDate());
  return { start: fromZonedTime(startLocal, DASHBOARD_TZ), end: fromZonedTime(addDays(startLocal, 1), DASHBOARD_TZ) };
}

const TERMINAL_REQUIREMENT_STATUSES: ReadonlySet<string> = new Set(['completed', 'closed', 'deal', 'cancelled', 'canceled', 'rejected', 'invalid']);
export const REQUIREMENT_PENDING_WINDOW_MS = 168 * 60 * 60 * 1000;

/**
 * Requirements Pending: non-terminal, created within the rolling previous 168 hours. A requirement is eligible while it is younger than
 * exactly seven days and disappears at the seven-day anniversary of its `createdAt` (age 168:00:00.000 is excluded).
 */
export function isPendingRequirement(requirement: { status: string | null; createdAt: Date }, now: Date): boolean {
  if (TERMINAL_REQUIREMENT_STATUSES.has(normalizeLabel(requirement.status))) return false;
  const age = now.getTime() - requirement.createdAt.getTime();
  return age >= 0 && age < REQUIREMENT_PENDING_WINDOW_MS;
}

// ── chart buckets ─────────────────────────────────────────────────────────────

export type Grouping = 'day' | 'week' | 'month';
export interface Bucket { key: string; label: string; start: Date; end: Date; count: number }

const pad = (n: number) => String(n).padStart(2, '0');
const localKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Every interval of the range, in order, including empty ones. Day: each calendar day. Week: each Monday-Sunday week that intersects the
 * range (keyed by its Monday). Month: each calendar month. `from` / `to` are inclusive local dates (yyyy-MM-dd) in Asia/Kolkata.
 */
export function chartBuckets(from: string, to: string, grouping: Grouping): Bucket[] {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const first = new Date(fy, fm - 1, fd);
  const last = new Date(ty, tm - 1, td);
  let cursor = grouping === 'week' ? startOfWeek(first, { weekStartsOn: 1 }) : grouping === 'month' ? startOfMonth(first) : first;
  const buckets: Bucket[] = [];
  while (cursor <= last && buckets.length < 2000) {
    const next = grouping === 'day' ? addDays(cursor, 1) : grouping === 'week' ? addDays(cursor, 7) : addMonths(cursor, 1);
    const label = grouping === 'month'
      ? `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`
      : grouping === 'week'
        ? `${pad(cursor.getDate())} ${MONTHS[cursor.getMonth()]} – ${pad(addDays(cursor, 6).getDate())} ${MONTHS[addDays(cursor, 6).getMonth()]}`
        : `${pad(cursor.getDate())} ${MONTHS[cursor.getMonth()]}`;
    buckets.push({ key: localKey(cursor), label, start: fromZonedTime(cursor, DASHBOARD_TZ), end: fromZonedTime(next, DASHBOARD_TZ), count: 0 });
    cursor = next;
  }
  return buckets;
}

/** Counts each instant into the bucket that holds it (instants outside every bucket are ignored). */
export function fillBuckets(buckets: Bucket[], instants: Date[]): Bucket[] {
  const filled = buckets.map((bucket) => ({ ...bucket }));
  for (const instant of instants) {
    const bucket = filled.find((candidate) => instant >= candidate.start && instant < candidate.end);
    if (bucket) bucket.count++;
  }
  return filled;
}

// ── stage transitions ───────────────────────────────────────────────────────────

const STAGE_INDEX = new Map<string, number>(ANALYTICS_STAGES.map((stage, index) => [stage, index]));
const stageRank = (stage: string) => STAGE_INDEX.get(stage) ?? Number.MAX_SAFE_INTEGER;

/**
 * Stage Changes by Person: unique leads per exact (previous stage, new stage) pair. The input is already one row per (lead, pair); rows
 * without both stages are ignored. Every count is positive (reverse or reopened moves are just other pairs). Ordered by the configured
 * stage catalogue (previous, then new), then by name for stages outside it.
 */
export function transitionCounts(rows: Array<{ leadId: string; previousStage: string | null; newStage: string | null }>) {
  const pairs = new Map<string, { previousStage: string; newStage: string; leads: Set<string> }>();
  for (const row of rows) {
    const previous = row.previousStage?.trim();
    const next = row.newStage?.trim();
    if (!previous || !next) continue;
    const key = `${previous}\u0000${next}`;
    const entry = pairs.get(key) ?? { previousStage: previous, newStage: next, leads: new Set<string>() };
    entry.leads.add(row.leadId);
    pairs.set(key, entry);
  }
  return [...pairs.values()]
    .map(({ previousStage, newStage, leads }) => ({ previousStage, newStage, label: `${previousStage} → ${newStage}`, leads: leads.size }))
    .sort((a, b) => stageRank(a.previousStage) - stageRank(b.previousStage) || stageRank(a.newStage) - stageRank(b.newStage)
      || a.previousStage.localeCompare(b.previousStage) || a.newStage.localeCompare(b.newStage));
}

// ── cursor pagination ───────────────────────────────────────────────────────────

export interface Sortable { id: string; at: Date }

export const encodeCursor = (item: Sortable) => Buffer.from(`${item.at.toISOString()}|${item.id}`, 'utf8').toString('base64url');

export function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null;
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  const split = text.indexOf('|');
  const at = new Date(text.slice(0, split));
  const id = text.slice(split + 1);
  if (split < 0 || Number.isNaN(at.getTime()) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('Invalid cursor');
  return { at, id };
}

/**
 * One page after `cursor` from items already in their stable order (`compare`), with the next cursor. The cursor names the last item
 * returned, so a page never repeats or skips an item that still qualifies, even when earlier items were completed meanwhile.
 */
export function pageAfter<T extends Sortable>(items: T[], compare: (a: Sortable, b: Sortable) => number, cursor: string | undefined, limit: number) {
  const after = decodeCursor(cursor);
  const rest = after ? items.filter((item) => compare(item, after) > 0) : items;
  const page = rest.slice(0, limit);
  const hasMore = rest.length > limit;
  return { items: page, hasMore, nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1]) : null };
}

/** Due time, then id (follow-ups). */
export const byDueThenId = (a: Sortable, b: Sortable) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Newest created first, then id (requirements). */
export const byNewestThenId = (a: Sortable, b: Sortable) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
