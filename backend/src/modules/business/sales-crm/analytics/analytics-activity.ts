import { informationAddedCount, isCompletedCall, isCompletedMeeting } from './analytics-metrics';

/**
 * The canonical CRM activity model (2026-12-01). Every Activity KPI, chart, table and export, and the Leads & Follow-up conversion rate,
 * read the events this module produces, so there is one classification rule in one place.
 *
 * Sources (the record a user action is stored in):
 *   lead         `LeadActivity` rows on a lead (calls, meetings, notes, stage changes, information added, lead creation, deal and
 *                ownership actions, logged communications)
 *   followup     `FollowUp` records: created (createdAt, by its creator) and completed (completedAt, by the person who completed it)
 *   requirement  `SalesCrmRequirementActivity` rows (created, updated, status changed, trainer selected / approved / rejected,
 *                transferred to pipeline, manual call / email / meeting / note)
 *   client       `SalesCrmClientActivity` rows (manual call / email / meeting / note)
 *
 * Identity and deduplication: `key` = source + record id (+ the follow-up lifecycle step, because creating and completing a follow-up are
 * two different actions on one record). Events are de-duplicated by key, so a row read twice is counted once.
 *
 * Not counted (never user work, or a mirror of a record counted at its source):
 *   - any row without an acting user (`createdById` null);
 *   - lead rows that mirror another record: `Follow-up Added`, `Follow-up Updated`, `Follow-up Done` (the follow-up record is counted;
 *     `Follow-up Done` only names who completed it), `Requirement Added`, `Requirement Updated` (legacy mirrors of requirement records);
 *   - `Lead Updated` rows that filled no empty field (an edit with nothing added is not counted as work);
 *   - communication delivery events written by the system: `Email Failed`, `WhatsApp Failed`, `Teams Failed`, `WhatsApp Opened`;
 *   - requirement `NOTE` rows written by background trainer matching (metadata `matchCount`, `reason` or `error`);
 *   - audit / event-log rows (never read here).
 */
export type ActivitySource = 'lead' | 'followup' | 'requirement' | 'client';
export type ActivityCategory = 'stageChange' | 'informationAdded' | 'call' | 'meeting' | 'followup' | 'requirement' | 'client' | 'otherLead';

/** One primary category per event, in this precedence, so a stacked chart or heatmap never counts an event twice. */
export const CATEGORY_PRECEDENCE: readonly ActivityCategory[] = ['stageChange', 'informationAdded', 'call', 'meeting', 'followup', 'requirement', 'client', 'otherLead'];
/** Column order of the Activity Type charts (approved 2026-12-01). */
export const CATEGORY_COLUMNS: readonly ActivityCategory[] = ['otherLead', 'call', 'meeting', 'followup', 'requirement', 'client', 'informationAdded', 'stageChange'];
export const CATEGORY_LABELS: Record<ActivityCategory, string> = {
  otherLead: 'Other Lead Activity', call: 'Calls', meeting: 'Meetings', followup: 'Follow-ups', requirement: 'Requirements', client: 'Client Activity', informationAdded: 'Information Added', stageChange: 'Stage Changes',
};
export const SOURCES: readonly ActivitySource[] = ['lead', 'followup', 'requirement', 'client'];

export interface ActivityEvent {
  key: string;
  source: ActivitySource;
  recordId: string;
  actorId: string;
  occurredAt: Date;
  leadId: string | null;
  category: ActivityCategory;
  /** Previously empty lead fields this event filled (`addedFields`); 0 for every other event. */
  fieldsAdded: number;
  /** A follow-up completion (counted by Follow-ups Completed). */
  followupCompleted: boolean;
  /** For a stage change: the stage the lead moved into. */
  newStage: string | null;
}

const STAGE_CHANGE_TYPES: ReadonlySet<string> = new Set(['Status Changed', 'Stage Change']);
const LEAD_MIRROR_TYPES: ReadonlySet<string> = new Set(['Follow-up Added', 'Follow-up Updated', 'Follow-up Done', 'Requirement Added', 'Requirement Updated']);
const SYSTEM_DELIVERY_TYPES: ReadonlySet<string> = new Set(['Email Failed', 'WhatsApp Failed', 'Teams Failed', 'WhatsApp Opened']);
const SYSTEM_REQUIREMENT_NOTE_KEYS = ['matchCount', 'reason', 'error'];

/** The first category of the precedence list the event qualifies for. */
function primary(flags: Partial<Record<ActivityCategory, boolean>>): ActivityCategory {
  return CATEGORY_PRECEDENCE.find((category) => flags[category]) ?? 'otherLead';
}

export interface LeadActivityRow { id: string; leadId: string; activityType: string; newStage: string | null; occurredAt: Date; createdById: string | null; stageDetails?: unknown }

/** A `LeadActivity` row as a canonical event, or null when it is not counted (see the module note). */
export function classifyLeadActivity(row: LeadActivityRow): ActivityEvent | null {
  const type = row.activityType.trim();
  if (!row.createdById || LEAD_MIRROR_TYPES.has(type) || SYSTEM_DELIVERY_TYPES.has(type)) return null;
  const fieldsAdded = informationAddedCount(row.stageDetails);
  if (type === 'Lead Updated' && fieldsAdded === 0) return null;
  const category = primary({
    stageChange: STAGE_CHANGE_TYPES.has(type),
    informationAdded: fieldsAdded > 0,
    call: isCompletedCall(type),
    meeting: isCompletedMeeting(type),
    otherLead: true,
  });
  return {
    key: `lead:${row.id}`, source: 'lead', recordId: row.id, actorId: row.createdById, occurredAt: row.occurredAt, leadId: row.leadId, category,
    fieldsAdded, followupCompleted: false, newStage: category === 'stageChange' ? row.newStage : null,
  };
}

export interface RequirementActivityRow { id: string; requirementId: string; leadId: string | null; activityType: string; metadata: unknown; occurredAt: Date; createdById: string | null }

/** A requirement activity as a canonical event, or null for background notes and rows without an actor. */
export function classifyRequirementActivity(row: RequirementActivityRow): ActivityEvent | null {
  const type = row.activityType.trim().toUpperCase();
  if (!row.createdById) return null;
  const metadata = row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {};
  if (type === 'NOTE' && SYSTEM_REQUIREMENT_NOTE_KEYS.some((key) => key in metadata)) return null;
  const category = primary({ call: type === 'CALL', meeting: type === 'MEETING', requirement: true });
  return { key: `requirement:${row.id}`, source: 'requirement', recordId: row.id, actorId: row.createdById, occurredAt: row.occurredAt, leadId: row.leadId, category, fieldsAdded: 0, followupCompleted: false, newStage: null };
}

export interface ClientActivityRow { id: string; activityType: string; occurredAt: Date; createdById: string | null }

export function classifyClientActivity(row: ClientActivityRow): ActivityEvent | null {
  const type = row.activityType.trim().toUpperCase();
  if (!row.createdById) return null;
  const category = primary({ call: type === 'CALL', meeting: type === 'MEETING', client: true });
  return { key: `client:${row.id}`, source: 'client', recordId: row.id, actorId: row.createdById, occurredAt: row.occurredAt, leadId: null, category, fieldsAdded: 0, followupCompleted: false, newStage: null };
}

export interface FollowupRow { id: string; leadId: string; createdAt: Date; createdById: string | null; completedAt: Date | null; status: string }

/**
 * A follow-up's lifecycle events: its creation (by its creator) and, when completed, its completion (by `completedBy`, the actor of the
 * `Follow-up Done` row that names it, else its creator). One completion per follow-up, however many update rows it has.
 */
export function followupEvents(row: FollowupRow, completedBy: string | null, include: { created: boolean; completed: boolean }): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  if (include.created && row.createdById) {
    events.push({ key: `followup:${row.id}:created`, source: 'followup', recordId: row.id, actorId: row.createdById, occurredAt: row.createdAt, leadId: row.leadId, category: 'followup', fieldsAdded: 0, followupCompleted: false, newStage: null });
  }
  const completer = completedBy ?? row.createdById;
  if (include.completed && row.completedAt && row.status.trim().toLowerCase() === 'completed' && completer) {
    events.push({ key: `followup:${row.id}:completed`, source: 'followup', recordId: row.id, actorId: completer, occurredAt: row.completedAt, leadId: row.leadId, category: 'followup', fieldsAdded: 0, followupCompleted: true, newStage: null });
  }
  return events;
}

/** Keeps the first event of each key (source + record id [+ follow-up step]). */
export function dedupeEvents(events: Iterable<ActivityEvent | null>): ActivityEvent[] {
  const seen = new Map<string, ActivityEvent>();
  for (const event of events) if (event && !seen.has(event.key)) seen.set(event.key, event);
  return [...seen.values()].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.key.localeCompare(b.key));
}

// ── buckets ────────────────────────────────────────────────────────────────

export interface TimeBucket { key: string; label: string; start: Date; end: Date }

/** The bucket holding an instant (binary search over ordered, non-overlapping buckets), or -1. */
export function bucketIndex(buckets: readonly TimeBucket[], instant: Date): number {
  const time = instant.getTime();
  let low = 0, high = buckets.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (time < buckets[mid].start.getTime()) high = mid - 1;
    else if (time >= buckets[mid].end.getTime()) low = mid + 1;
    else return mid;
  }
  return -1;
}

export interface PersonRef { id: string; name: string }
const byName = (a: PersonRef, b: PersonRef) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** distinct ÷ distinct × 100, one decimal; 0 when nothing was worked (never negative, never above 100 for subsets). */
export function rate(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.round((Math.min(numerator, denominator) / denominator) * 1000) / 10 : 0;
}

// ── Activity section ───────────────────────────────────────────────────────

export interface ActivityTotals {
  totalActivities: number; leadActivities: number; completedCalls: number; meetingsHeld: number;
  requirementActivities: number; followupsCompleted: number; informationFieldsAdded: number; stageChanges: number;
}

function totals(events: readonly ActivityEvent[]): ActivityTotals {
  const out: ActivityTotals = { totalActivities: 0, leadActivities: 0, completedCalls: 0, meetingsHeld: 0, requirementActivities: 0, followupsCompleted: 0, informationFieldsAdded: 0, stageChanges: 0 };
  for (const event of events) {
    out.totalActivities++;
    if (event.source === 'lead') out.leadActivities++;
    if (event.category === 'call') out.completedCalls++;
    if (event.category === 'meeting') out.meetingsHeld++;
    if (event.source === 'requirement') out.requirementActivities++;
    if (event.followupCompleted) out.followupsCompleted++;
    out.informationFieldsAdded += event.fieldsAdded;
    if (event.category === 'stageChange') out.stageChanges++;
  }
  return out;
}

const emptyCategories = () => Object.fromEntries(CATEGORY_COLUMNS.map((category) => [category, 0])) as Record<ActivityCategory, number>;
const emptySources = () => Object.fromEntries(SOURCES.map((source) => [source, 0])) as Record<ActivitySource, number>;

/**
 * The whole Activity section from canonical events: the eight KPIs, the six visuals and the table. `people` are the authorized people
 * in view (each appears, with zeros when they did nothing); events by anyone else are not shown.
 */
export function computeActivitySection(events: readonly ActivityEvent[], people: readonly PersonRef[], buckets: readonly TimeBucket[]) {
  const ids = new Set(people.map((person) => person.id));
  const scoped = events.filter((event) => ids.has(event.actorId));
  const byPerson = new Map<string, ActivityEvent[]>(people.map((person) => [person.id, []]));
  for (const event of scoped) byPerson.get(event.actorId)!.push(event);

  const perPerson = [...people].sort(byName).map((person) => {
    const own = byPerson.get(person.id) ?? [];
    const categories = emptyCategories();
    const sources = emptySources();
    const worked = new Set<string>();
    const stageChanged = new Set<string>();
    const informed = new Set<string>();
    for (const event of own) {
      categories[event.category]++;
      sources[event.source]++;
      if (event.leadId) {
        worked.add(event.leadId);
        if (event.category === 'stageChange') stageChanged.add(event.leadId);
        if (event.fieldsAdded > 0) informed.add(event.leadId);
      }
    }
    return { person, own, categories, sources, worked, stageChanged, informed, totals: totals(own) };
  });

  const overTime = buckets.map((bucket) => ({ key: bucket.key, label: bucket.label, categories: emptyCategories(), total: 0, calls: 0, meetings: 0 }));
  for (const event of scoped) {
    const index = bucketIndex(buckets, event.occurredAt);
    if (index < 0) continue;
    overTime[index].categories[event.category]++;
    overTime[index].total++;
    if (event.category === 'call') overTime[index].calls++;
    if (event.category === 'meeting') overTime[index].meetings++;
  }

  const sortRate = <T extends { personName: string; rate: number }>(rows: T[]) => rows.sort((a, b) => b.rate - a.rate || a.personName.localeCompare(b.personName, 'en', { sensitivity: 'base' }));
  return {
    kpis: totals(scoped),
    typeByPerson: perPerson.map((row) => ({ personId: row.person.id, personName: row.person.name, counts: CATEGORY_COLUMNS.map((category) => row.categories[category]), total: row.own.length })),
    typeOverTime: overTime.map((bucket) => ({ key: bucket.key, label: bucket.label, counts: CATEGORY_COLUMNS.map((category) => bucket.categories[category]), total: bucket.total })),
    stageChangeRate: sortRate(perPerson.map((row) => ({ personId: row.person.id, personName: row.person.name, numerator: row.stageChanged.size, denominator: row.worked.size, rate: rate(row.stageChanged.size, row.worked.size) }))),
    informationAddedRate: sortRate(perPerson.map((row) => ({ personId: row.person.id, personName: row.person.name, numerator: row.informed.size, denominator: row.worked.size, rate: rate(row.informed.size, row.worked.size), fieldsAdded: row.totals.informationFieldsAdded }))),
    callsMeetingsOverTime: overTime.map((bucket) => ({ key: bucket.key, label: bucket.label, calls: bucket.calls, meetings: bucket.meetings })),
    workDistribution: perPerson
      .map((row) => ({ personId: row.person.id, personName: row.person.name, total: row.own.length, counts: SOURCES.map((source) => row.sources[source]) }))
      .sort((a, b) => b.total - a.total || a.personName.localeCompare(b.personName, 'en', { sensitivity: 'base' })),
    table: perPerson.map((row) => ({ personId: row.person.id, personName: row.person.name, ...row.totals })),
  };
}

// ── Leads & Follow-up: conversion rate by person over time ─────────────────

export const CONVERSION_STAGES: ReadonlySet<string> = new Set(['Level 5', 'Level 6', 'Closed']);

/**
 * Conversion rate by person over time (approved 2026-12-01):
 *   numerator   = distinct leads the person moved INTO Level 5, Level 6 or Closed during the bucket (stage-change events they performed);
 *   denominator = distinct leads on which the same person performed at least one qualifying canonical activity during the bucket;
 *   rate        = numerator ÷ denominator × 100, 0 when the denominator is 0.
 * A lead counts once per person per bucket on each side, however many qualifying moves or activities it had; a reverse move never
 * subtracts. The stage change itself is a qualifying activity, so the numerator is always within the denominator (0–100%).
 */
export function conversionByPersonOverTime(events: readonly ActivityEvent[], people: readonly PersonRef[], buckets: readonly TimeBucket[]) {
  const rows = new Map(people.map((person) => [person.id, { converted: buckets.map(() => new Set<string>()), worked: buckets.map(() => new Set<string>()) }]));
  for (const event of events) {
    const row = rows.get(event.actorId);
    if (!row || !event.leadId) continue;
    const index = bucketIndex(buckets, event.occurredAt);
    if (index < 0) continue;
    row.worked[index].add(event.leadId);
    if (event.category === 'stageChange' && event.newStage && CONVERSION_STAGES.has(event.newStage.trim())) row.converted[index].add(event.leadId);
  }
  return [...people].sort(byName).map((person) => {
    const row = rows.get(person.id)!;
    const converted = row.converted.map((set) => set.size);
    const worked = row.worked.map((set) => set.size);
    return { personId: person.id, personName: person.name, converted, worked, rate: converted.map((value, index) => rate(value, worked[index])) };
  });
}

/** Counts per person per bucket (follow-ups created, follow-ups due): every person and every bucket, zeros included. */
export function countByPersonOverTime(items: ReadonlyArray<{ personId: string | null; at: Date }>, people: readonly PersonRef[], buckets: readonly TimeBucket[]) {
  const rows = new Map(people.map((person) => [person.id, buckets.map(() => 0)]));
  for (const item of items) {
    const row = item.personId ? rows.get(item.personId) : undefined;
    if (!row) continue;
    const index = bucketIndex(buckets, item.at);
    if (index >= 0) row[index]++;
  }
  return [...people].sort(byName).map((person) => {
    const counts = rows.get(person.id)!;
    return { personId: person.id, personName: person.name, counts, total: counts.reduce((sum, value) => sum + value, 0) };
  });
}
