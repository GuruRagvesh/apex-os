import { Period, inPeriod, inPeriods } from './analytics-time';
import { ALead } from './analytics.types';

/** The row that holds new leads whose creator is unknown or is not one of the people the view lists. */
export const UNASSIGNED_PERSON_ID = '__unassigned__';
export const UNASSIGNED_PERSON_NAME = 'Unassigned';

/**
 * The single canonical meaning of "New leads added" (Analytics):
 *
 *   distinct, accessible (scoped, non-archived) lead records whose own `createdAt` falls inside the selected period.
 *
 * - Every lead contributes at most once, however many creation activities it has ("Created" and "Lead Created" are two
 *   names for one event; legacy imports may even hold both).
 * - The date is the lead's `createdAt`, read in the analytics time zone with the inclusive period rule (`inPeriod`).
 * - Attribution to a person: the lead's canonical creator `createdById`; when that is missing, the creator of the
 *   lead's earliest creation activity (`creationActors`); otherwise nobody, which is the explicit Unassigned row.
 *   The current owner never matters: a lead created by one person and since reassigned still counts for its creator.
 * - With an employee filter only the leads that employee created are counted, in every view.
 */
export function canonicalNewLeads(input: { leads: ALead[]; period: Period; periods?: readonly Period[]; creationActors?: ReadonlyMap<string, string | null>; employeeId?: string | null }): Array<{ lead: ALead; creatorId: string | null }> {
  const { leads, period, periods, creationActors, employeeId } = input;
  const seen = new Set<string>();
  const out: Array<{ lead: ALead; creatorId: string | null }> = [];
  for (const lead of leads) {
    if (seen.has(lead.id) || !(periods?.length ? inPeriods(lead.createdAt, periods) : inPeriod(lead.createdAt, period))) continue;
    seen.add(lead.id);
    const creatorId = lead.createdById ?? creationActors?.get(lead.id) ?? null;
    if (employeeId && creatorId !== employeeId) continue;
    out.push({ lead, creatorId });
  }
  return out;
}

/** Counts of the canonical new leads per creator id; `null` is the Unassigned bucket. The sum of the map equals the canonical total. */
export function newLeadsByCreator(newLeads: Array<{ creatorId: string | null }>, visiblePersonIds: ReadonlySet<string>): { byPerson: Map<string, number>; unassigned: number } {
  const byPerson = new Map<string, number>();
  let unassigned = 0;
  for (const { creatorId } of newLeads) {
    if (creatorId && visiblePersonIds.has(creatorId)) byPerson.set(creatorId, (byPerson.get(creatorId) ?? 0) + 1);
    else unassigned++;
  }
  return { byPerson, unassigned };
}
