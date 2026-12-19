import { ANALYTICS_STAGES, ANALYTICS_SYSTEM_ACTIVITY_TYPES } from '../analytics/analytics.constants';
import { isOpenFollowup, normalizeLabel } from './dashboard-overview';

/**
 * The team Dashboard and Analytics report rules (2026-12-07). Pure: no database and no clock of their own, so every count and its
 * popup share one predicate and are unit-tested together.
 */

/** Activity types that record a stage change (the Apex name and the legacy one). */
export const STAGE_CHANGE_TYPES = ['Status Changed', 'Stage Change'] as const;

/**
 * Which stages count as "active" for the Active Leads card. NOT confirmed by the owner (2026-12-07). The card and its Leads-page
 * drill-through (`kpi=active`) both use the existing CRM rule (every stage except Closed, Invalid and Hold: LEAD_INACTIVE_STAGES), so
 * they agree; the card is labelled "definition awaiting confirmation" until this flag is set to true.
 */
export const ACTIVE_LEADS_DEFINITION_CONFIRMED = false;
/** Whether Total / Active are the current scoped inventory (recommended, NOT confirmed 2026-12-07). */
export const INVENTORY_DEFINITION_CONFIRMED = false;
/** Overdue = incomplete and due before now (recommended, NOT confirmed 2026-12-07). */
export const OVERDUE_DEFINITION_CONFIRMED = false;

/** A genuine transition: both stages recorded and different after trimming (an unchanged save is not a stage change). */
export function isGenuineTransition(previousStage: string | null | undefined, newStage: string | null | undefined): boolean {
  const before = (previousStage ?? '').trim();
  const after = (newStage ?? '').trim();
  return Boolean(before && after && before !== after);
}

/** A manually recorded activity (not one the system writes for itself): the canonical "engagement" rule of Analytics. */
export function isManualActivity(type: string | null | undefined): boolean {
  return Boolean(type && type.trim()) && !ANALYTICS_SYSTEM_ACTIVITY_TYPES.has((type ?? '').trim());
}

/**
 * A planned call or follow-up (owner 2026-12-19): every scheduled follow-up counts, whatever its type and wherever its date was entered
 * (a stage change's retry, callback, follow-up, revisit, first call or meeting date, Add Activity, Add Follow-up); cancelled ones do not.
 */
export function isPlannedCall(row: { status: string | null }): boolean {
  const status = normalizeLabel(row.status);
  return status !== 'cancelled' && status !== 'canceled';
}

/** A call marked Done: the only calls the Calls by Person count shows. */
export function isDoneCall(row: { status: string | null; completedAt?: Date | null }): boolean {
  return normalizeLabel(row.status) === 'completed';
}

/** How far back unfinished plans are carried into a period's Planned count (owner 2026-12-19). */
export const PLANNED_CARRY_OVER_DAYS = 7;
export const carryOverStart = (from: Date) => new Date(from.getTime() - PLANNED_CARRY_OVER_DAYS * 86_400_000);

/**
 * Planned = due in the period, or due in the 7 days before it and still not done when it began. Done = marked done in the period,
 * whenever it was due.
 */
export function callPeriodFlags(row: { status: string | null; dueAt: Date | null; completedAt: Date | null }, from: Date, until: Date) {
  const inside = (date: Date | null) => Boolean(date && date >= from && date < until);
  const openAtStart = row.completedAt ? row.completedAt >= from : isOpenFollowup(row.status);
  const carriedOver = Boolean(row.dueAt && row.dueAt >= carryOverStart(from) && row.dueAt < from) && openAtStart;
  return { planned: inside(row.dueAt) || carriedOver, done: isDoneCall(row) && inside(row.completedAt) };
}

/** A follow-up's state for the Follow-up report, `now` given. */
export function followupState(row: { status: string | null; completedAt: Date | null; dueAt: Date | null }, overdueCutoff: Date): 'completed' | 'overdue' | 'pending' | 'cancelled' {
  const status = normalizeLabel(row.status);
  if (status === 'completed') return 'completed';
  if (status === 'cancelled' || status === 'canceled') return 'cancelled';
  if (!isOpenFollowup(row.status) || row.completedAt) return 'completed';
  if (row.dueAt && row.dueAt < overdueCutoff) return 'overdue';
  return 'pending';
}

export interface PersonRef { id: string; name: string }

export interface PersonRow { personId: string | null; personName: string; inScopeDirectory: boolean; count: number; leads?: number; extra?: Record<string, number> }

/**
 * One row per authorised person (zeros kept), plus any other person the data names (an inactive or former owner is never dropped:
 * shown with `inScopeDirectory: false`), plus "Unassigned" for records without a person. Sorted by count (high first), then name,
 * then id, so ties are stable. Ids stay separate from names.
 */
export function personRows(directory: PersonRef[], counts: Map<string | null, { count: number; leads?: number; extra?: Record<string, number> }>, names: Map<string, string>, options: { keepZeros?: boolean } = {}): PersonRow[] {
  const keepZeros = options.keepZeros !== false;
  const known = new Set(directory.map((person) => person.id));
  const rows: PersonRow[] = [];
  for (const person of directory) {
    const value = counts.get(person.id);
    if (!value && !keepZeros) continue;
    rows.push({ personId: person.id, personName: person.name, inScopeDirectory: true, count: value?.count ?? 0, leads: value?.leads ?? 0, ...(value?.extra ? { extra: value.extra } : {}) });
  }
  for (const [id, value] of counts) {
    if (id === null || known.has(id)) continue;
    rows.push({ personId: id, personName: names.get(id) ?? 'Former member', inScopeDirectory: false, count: value.count, leads: value.leads ?? 0, ...(value.extra ? { extra: value.extra } : {}) });
  }
  const unassigned = counts.get(null);
  if (unassigned && unassigned.count) rows.push({ personId: null, personName: 'Unassigned', inScopeDirectory: false, count: unassigned.count, leads: unassigned.leads ?? 0, ...(unassigned.extra ? { extra: unassigned.extra } : {}) });
  return rows.sort((a, b) => b.count - a.count || a.personName.localeCompare(b.personName, 'en', { sensitivity: 'base' }) || String(a.personId).localeCompare(String(b.personId)));
}

/** Count rows by a key, with the distinct leads behind each key. */
export function tally<T>(rows: T[], keyOf: (row: T) => string | null, leadOf?: (row: T) => string | null): Map<string | null, { count: number; leads: number }> {
  const counts = new Map<string | null, { count: number; leadSet: Set<string> }>();
  for (const row of rows) {
    const key = keyOf(row);
    const entry = counts.get(key) ?? { count: 0, leadSet: new Set<string>() };
    entry.count++;
    const lead = leadOf?.(row);
    if (lead) entry.leadSet.add(lead);
    counts.set(key, entry);
  }
  return new Map([...counts].map(([key, value]) => [key, { count: value.count, leads: value.leadSet.size }]));
}

/**
 * Leads by current stage in the configured CRM order (every stage, zeros kept, including Cold, Hold, Invalid and Closed), then any
 * stage the data holds that is not in the list (never dropped). Counts only: no conversion rate is implied.
 */
export function stageRows(counts: Map<string, number>): Array<{ stage: string; leads: number; configured: boolean }> {
  const configured = ANALYTICS_STAGES.map((stage) => ({ stage, leads: counts.get(stage) ?? 0, configured: true }));
  const others = [...counts].filter(([stage]) => !(ANALYTICS_STAGES as readonly string[]).includes(stage)).sort(([a], [b]) => a.localeCompare(b)).map(([stage, leads]) => ({ stage, leads, configured: false }));
  return [...configured, ...others];
}

/** A lead's recorded sources: the field holds one or several comma-separated names; spacing and case are normalised for grouping. */
export function sourcesOf(value: string | null | undefined): string[] {
  const out = new Map<string, string>();
  for (const raw of (value ?? '').split(',')) {
    const source = raw.trim().replace(/\s+/g, ' ');
    if (source) out.set(source.toLocaleLowerCase('en-US'), source);
  }
  return [...out.values()];
}

/** "N activities across M leads" (singular forms when 1). */
export function activitiesAcrossLeads(activities: number, leads: number): string {
  return `${activities} ${activities === 1 ? 'activity' : 'activities'} across ${leads} ${leads === 1 ? 'lead' : 'leads'}`;
}
