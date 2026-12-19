import { addDays, format, startOfMonth, startOfWeek } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { ANALYTICS_STAGES } from '../analytics/analytics.constants';
import { normalizeLabel } from './dashboard-overview';
import { DATE_PRESET_LABELS, DateFilterError, DatePreset, DATE_PRESETS, MAX_RANGE_DAYS, isCalendarDay, resolveDateFilter } from './crm-date-presets';
import { sourcesOf } from './team-dashboard-rules';
import { linkedinKey, phoneIdentity } from '../leads/lead-identity';

/**
 * The six lead reports of Analytics and Reports (2026-12-08): Lead Follow-up Analysis by User, Leads with No Contact, Lead Stage
 * Change Report, Duplicate Leads Report, Leads with Incomplete Information and Lead Source Report. Pure: no database and no clock of
 * their own, so every count, its popup and every boundary share one predicate and are unit-tested together.
 */

// ── dates ─────────────────────────────────────────────────────────────────────

/**
 * The report date presets: the shared Dashboard presets (same keys, same owner-confirmed meanings) plus the periods the reports
 * add. "Last one month" / "Last three months" keep the owner's calendar meaning (the whole previous calendar month / three months);
 * the rolling "Last N days" presets are separate keys and never stand in for them. The financial year and quarters come from the
 * configured financial-year start month, as on the Dashboard.
 */
export const REPORT_EXTRA_PRESETS = ['all-time', 'this-week', 'this-month', 'last-30-days', 'last-60-days', 'last-90-days', 'last-180-days', 'last-365-days', 'this-year', 'last-year'] as const;
export type ReportExtraPreset = (typeof REPORT_EXTRA_PRESETS)[number];
export type ReportDatePreset = DatePreset | ReportExtraPreset;

export const REPORT_DATE_PRESETS: readonly ReportDatePreset[] = [
  'all-time', 'today', 'yesterday', 'this-week', 'last-week', 'last-10-days', 'this-month', 'last-month', 'last-3-months',
  'last-30-days', 'last-60-days', 'last-90-days', 'last-180-days', 'last-365-days', 'this-quarter', 'last-quarter', 'this-year', 'last-year',
  'this-fy', 'last-fy', 'date', 'custom',
];

export const REPORT_DATE_PRESET_LABELS: Record<ReportDatePreset, string> = {
  ...DATE_PRESET_LABELS,
  'all-time': 'All time',
  'this-week': 'This week',
  'this-month': 'This month',
  'last-month': 'Last month',
  'last-3-months': 'Last three months',
  'last-30-days': 'Last 30 days',
  'last-60-days': 'Last 60 days',
  'last-90-days': 'Last 90 days',
  'last-180-days': 'Last 180 days',
  'last-365-days': 'Last 365 days',
  'this-year': 'This year',
  'last-year': 'Last year',
};

/** The six reports open on All time: a lead cohort report means every lead until the person narrows it. */
export const DEFAULT_REPORT_PRESET: ReportDatePreset = 'all-time';

export interface ReportDateInput { preset?: string; date?: string; from?: string; to?: string }

/** A resolved report period: `bounded: false` is All time (no condition on the date at all, so a missing date never drops a row). */
export type ReportPeriod =
  | { bounded: false; preset: 'all-time'; label: string; timezone: string }
  | { bounded: true; preset: ReportDatePreset; label: string; from: string; to: string; fromInstant: Date; toExclusive: Date; timezone: string };

const DAY_FMT = (date: Date) => format(date, 'yyyy-MM-dd');

function extraDays(preset: Exclude<ReportExtraPreset, 'all-time'>, today: Date): { from: Date; to: Date } {
  switch (preset) {
    case 'this-week': return { from: startOfWeek(today, { weekStartsOn: 1 }), to: today };
    case 'this-month': return { from: startOfMonth(today), to: today };
    case 'this-year': return { from: new Date(today.getFullYear(), 0, 1), to: today };
    case 'last-year': return { from: new Date(today.getFullYear() - 1, 0, 1), to: new Date(today.getFullYear() - 1, 11, 31) };
    default: {
      // Rolling: today and the N - 1 days before it (the same shape as the Dashboard's "Last 10 days").
      const n = Number(preset.split('-')[1]);
      return { from: addDays(today, -(n - 1)), to: today };
    }
  }
}

/** Resolve one report date filter in the organisation's zone. Unknown presets and invalid dates are refused (never guessed). */
export function resolveReportPeriod(input: ReportDateInput | undefined, timezone: string, fyStartMonth: number, now: Date): ReportPeriod {
  const preset = (input?.preset ?? DEFAULT_REPORT_PRESET) as ReportDatePreset;
  if (!REPORT_DATE_PRESETS.includes(preset)) throw new DateFilterError('This date choice is not available');
  if (preset === 'all-time') return { bounded: false, preset, label: REPORT_DATE_PRESET_LABELS[preset], timezone };
  if ((DATE_PRESETS as readonly string[]).includes(preset)) {
    const resolved = resolveDateFilter({ datePreset: preset, date: input?.date, from: input?.from, to: input?.to }, timezone, fyStartMonth, now);
    if (resolved.status !== 'ok') throw new DateFilterError('This date choice is not available');
    const label = resolved.label.replace(DATE_PRESET_LABELS[preset as DatePreset], REPORT_DATE_PRESET_LABELS[preset]);
    return { bounded: true, preset, label, from: resolved.from, to: resolved.to, fromInstant: resolved.fromInstant, toExclusive: resolved.toExclusive, timezone };
  }
  const zoned = toZonedTime(now, timezone);
  const today = new Date(zoned.getFullYear(), zoned.getMonth(), zoned.getDate());
  const { from, to } = extraDays(preset as Exclude<ReportExtraPreset, 'all-time'>, today);
  const span = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
  if (span > MAX_RANGE_DAYS) throw new DateFilterError('Choose a range of five years or less');
  const fromDay = DAY_FMT(from);
  const toDay = DAY_FMT(to);
  return {
    bounded: true, preset, from: fromDay, to: toDay, timezone,
    label: `${REPORT_DATE_PRESET_LABELS[preset]} · ${fromDay === toDay ? fromDay : `${fromDay} to ${toDay}`}`,
    fromInstant: fromZonedTime(from, timezone),
    toExclusive: fromZonedTime(addDays(to, 1), timezone),
  };
}

/** True when `date` falls in the period. All time accepts everything, including a missing date. */
export function inReportPeriod(date: Date | null | undefined, period: ReportPeriod): boolean {
  if (!period.bounded) return true;
  return Boolean(date && date >= period.fromInstant && date < period.toExclusive);
}

/** The Prisma condition for a period on one column (`{}` for All time). */
/**
 * Activity Report (owner 2026-12-10): every kind of work on a lead after it is added, in display order. Stage Change = a stage move;
 * Add Activity = an activity a person recorded (Add Activity and Log Call); Add Follow-up = a follow-up scheduled; Follow-up Done = a
 * follow-up marked done; Add Requirement = a requirement added to the lead; then Add Note, Follow-up Edited (edited or rescheduled),
 * Lead Created, Lead Edited, Owner Changed (including ownership transfer requests), Requirement Edited (edited or status changed) and
 * Leads Merged.
 */
export const ACTIVITY_KINDS = [
  'stage-change', 'activity', 'follow-up', 'follow-up-done', 'requirement',
  'note', 'follow-up-edited', 'lead-created', 'lead-edited', 'owner-changed', 'requirement-edited', 'merged',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_KIND_LABELS: Record<ActivityKind, string> = {
  'stage-change': 'Stage Change', activity: 'Add Activity', 'follow-up': 'Add Follow-up', 'follow-up-done': 'Follow-up Done', requirement: 'Add Requirement',
  note: 'Add Note', 'follow-up-edited': 'Follow-up Edited', 'lead-created': 'Lead Created', 'lead-edited': 'Lead Edited', 'owner-changed': 'Change Owner',
  'requirement-edited': 'Requirement Edited', merged: 'Leads Merged',
};
/** The lead-activity names behind each kind that is read from the activity log (Add Activity is every name a person records). */
export const ACTIVITY_LOG_KINDS: ReadonlyArray<[ActivityKind, readonly string[]]> = [
  ['stage-change', ['Status Changed', 'Stage Change']],
  ['follow-up-done', ['Follow-up Done']],
  ['note', ['Note', 'NOTE']],
  ['follow-up-edited', ['Follow-up Updated']],
  ['lead-edited', ['Lead Updated']],
  ['owner-changed', ['Owner Changed', 'Ownership Transfer Requested']],
  ['merged', ['Lead Merged', 'Merged Into Lead']],
];

export function periodWhere(period: ReportPeriod, field: string): Record<string, unknown> {
  return period.bounded ? { [field]: { gte: period.fromInstant, lt: period.toExclusive } } : {};
}

export { isCalendarDay };

// ── names and labels ──────────────────────────────────────────────────────────

/** The concise label for a missing POC: the company is never substituted. */
export const POC_MISSING = 'POC not recorded';
export const NOT_RECORDED = 'Not recorded';
export const UNASSIGNED = 'Unassigned';

/** Lead Name is always the POC (trimmed, inner spacing collapsed). */
export function pocName(poc: string | null | undefined): string {
  const value = (poc ?? '').trim().replace(/\s+/g, ' ');
  return value || POC_MISSING;
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * Sort by POC name A-Z (asc) or Z-A (desc). A missing POC always sorts last, whichever way, and ties are broken by lead id so a
 * page boundary never moves between requests.
 */
export function comparePoc(direction: 'asc' | 'desc') {
  return (a: { id: string; poc: string | null }, b: { id: string; poc: string | null }) => {
    const an = (a.poc ?? '').trim();
    const bn = (b.poc ?? '').trim();
    if (!an !== !bn) return an ? -1 : 1;
    const order = collator.compare(an, bn);
    if (order) return direction === 'asc' ? order : -order;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

// ── follow-ups and contact ────────────────────────────────────────────────────

/** A follow-up marked Done: the CRM stores Done as status "Completed". */
export function isDoneFollowup(status: string | null | undefined): boolean {
  return normalizeLabel(status) === 'completed';
}

/** Names saved before the current Add Activity list, and the choice that finds them. */
const OLDER_ACTIVITY_NAMES: ReadonlyMap<string, string> = new Map(([
  ['First Call', 'Call'], ['Teams Call', 'Call'], ['Missed Call', 'Ringing / No Response'], ['Call Dropped', 'Disconnected'],
  ['Meeting', 'Meeting Set'], ['WhatsApp', 'SMS / WhatsApp'], ['SMS', 'SMS / WhatsApp'], ['LinkedIn', 'LinkedIn Text'], ['LinkedIn Message', 'LinkedIn Text'],
] as const).map(([older, current]) => [normalizeLabel(older), normalizeLabel(current)]));

/**
 * A type selection, matched on the normalised label ("Follow-up", "follow up" and "Follow_up" are one type). A name saved before the
 * current list also matches its current choice (Meeting → Meeting Set). Empty = every type.
 */
export function typeMatcher(selected: readonly string[] | undefined) {
  const wanted = new Set((selected ?? []).map((type) => normalizeLabel(type)).filter(Boolean));
  return (type: string | null | undefined) => {
    const name = normalizeLabel(type);
    return wanted.size === 0 || wanted.has(name) || wanted.has(OLDER_ACTIVITY_NAMES.get(name) ?? name);
  };
}

/** The choice a move to Closed or Hold counts under, from the reason picked in the stage pop-up ("Closed → No Response"); null when none. */
export function stageReasonType(newStage: string | null | undefined, stageDetails: unknown): string | null {
  const stage = (newStage ?? '').trim();
  const details = stageDetails && typeof stageDetails === 'object' ? (stageDetails as Record<string, unknown>) : {};
  const reason = stage === 'Closed' ? details.closureReason : stage === 'Hold' ? details.holdReason : null;
  if (typeof reason !== 'string' || !reason.trim()) return null;
  return reason.includes('→') ? reason.trim() : `${stage} → ${reason.trim()}`;
}

/**
 * Contacted: at least one qualifying follow-up record marked Done. Qualifying = any follow-up record (the follow-up category: Call
 * Back, Follow-up, Next Retry, Retry, Call and the CRM's other follow-up types) whose type is in the Activity Type selection (every
 * type when nothing is selected). A completion outside `period` does not count (All time counts every completion).
 */
export function isContacted(
  followups: ReadonlyArray<{ type: string | null; status: string | null; completedAt: Date | null }>,
  matchesType: (type: string | null | undefined) => boolean,
  period?: ReportPeriod,
): boolean {
  return followups.some((row) => isDoneFollowup(row.status) && matchesType(row.type) && (!period || inReportPeriod(row.completedAt, period)));
}

// ── incomplete information ────────────────────────────────────────────────────

/** The six checked fields, in report order, with their display names. */
export const INCOMPLETE_FIELDS = [
  ['phone', 'Phone Number'],
  ['email', 'Email'],
  ['location', 'Location'],
  ['leadSource', 'Lead Source'],
  ['designation', 'Designation'],
  ['companySize', 'Company Size'],
] as const;
export type IncompleteField = (typeof INCOMPLETE_FIELDS)[number][0];

/** A lead qualifies when at least this many of the six fields are missing (two do not qualify). */
export const INCOMPLETE_THRESHOLD = 3;

/** The CRM's existing placeholder rule (Data Health): blank, "-", "n/a", "na" and "unknown" are not meaningful values. */
export function isMeaningful(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  const text = String(value).trim().toLowerCase();
  return Boolean(text) && !['-', 'n/a', 'na', 'unknown'].includes(text);
}

export interface IncompleteInput {
  phone?: string | null;
  alternatePhone?: string | null;
  /** Normalised numbers from the phone index (primary, alternate and any additional numbers). */
  indexedPhones?: readonly string[];
  email?: string | null;
  location?: string | null;
  leadSource?: string | null;
  designation?: string | null;
  companySize?: string | null;
}

/** The display names of the missing fields, from the authoritative stored values (never a redacted view). */
export function missingLeadFields(lead: IncompleteInput): string[] {
  const hasPhone = isMeaningful(lead.phone) || isMeaningful(lead.alternatePhone) || Boolean(lead.indexedPhones?.some((value) => isMeaningful(value)));
  const present: Record<IncompleteField, boolean> = {
    phone: hasPhone,
    email: isMeaningful(lead.email),
    location: isMeaningful(lead.location),
    leadSource: sourcesOf(lead.leadSource).some((source) => isMeaningful(source)),
    designation: isMeaningful(lead.designation),
    companySize: isMeaningful(lead.companySize),
  };
  return INCOMPLETE_FIELDS.filter(([field]) => !present[field]).map(([, label]) => label);
}

export const qualifiesIncomplete = (missing: readonly string[]) => missing.length >= INCOMPLETE_THRESHOLD;

// ── duplicates ────────────────────────────────────────────────────────────────

/**
 * Duplicate rules (owner 2026-12-09): Lead Name (the default), Email, Phone Number or LinkedIn URL (2026-12-19). Lead Name means the same POC at the same company:
 * both must match, so two people at one company, or one name at two companies, are not duplicates. Company alone is not a rule.
 */
export const DUPLICATE_FIELDS = ['poc', 'email', 'phone', 'linkedin'] as const;
export type DuplicateField = (typeof DUPLICATE_FIELDS)[number];
export const DEFAULT_DUPLICATE_FIELD: DuplicateField = 'poc';
export const DUPLICATE_FIELD_LABELS: Record<DuplicateField, string> = { poc: 'Lead Name (POC + Company)', email: 'Email', phone: 'Phone Number', linkedin: 'LinkedIn URL' };

/** Lead Name key: POC and company, each compared like textKey; empty when either is missing or a placeholder. */
export function leadNameKey(poc: string | null | undefined, company: string | null | undefined): string {
  const a = textKey(poc);
  const b = textKey(company);
  return a && b && isMeaningful(a) && isMeaningful(b) ? `${a}|${b}` : '';
}

/** Company / POC: exact after trimming, case folding and collapsing repeated whitespace (no fuzzy identity matching). */
export function textKey(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

/** Email: the CRM's canonical rule (trimmed, lower case). No provider-specific alias folding. */
export function emailKey(value: string | null | undefined): string {
  const key = (value ?? '').trim().toLowerCase();
  return isMeaningful(key) ? key : '';
}

/**
 * Phone: the number a lead is unique by (phoneIdentity), so "+91 98765 43210" and "9876543210" are one number (owner 2026-12-19). A value
 * outside 7 to 15 digits has no key (it cannot be compared).
 */
export function phoneKey(value: string | null | undefined): string {
  return phoneIdentity(value);
}

export interface DuplicateCandidateLead {
  id: string;
  company: string | null;
  poc: string | null;
  email: string | null;
  phone: string | null;
  alternatePhone: string | null;
  linkedin?: string | null;
  indexedPhones: readonly string[];
}

/** Every key a lead contributes for a field (several for Phone Number: primary, alternate and indexed additional numbers). */
export function duplicateKeys(lead: DuplicateCandidateLead, field: DuplicateField): string[] {
  if (field === 'poc') return [leadNameKey(lead.poc, lead.company)].filter(Boolean);
  if (field === 'email') return [emailKey(lead.email)].filter(Boolean);
  if (field === 'linkedin') return [linkedinKey(lead.linkedin)].filter(Boolean);
  return [...new Set([lead.phone, lead.alternatePhone, ...lead.indexedPhones].map((value) => phoneKey(value)).filter(Boolean))];
}

export interface DuplicateGroup { key: string; leadIds: string[] }

/**
 * Candidate groups: one per key shared by two or more distinct leads. A lead is counted once per group even when several of its
 * numbers carry the same key. Sorted by size (largest first), then key, so pages are stable.
 */
export function duplicateGroups(leads: readonly DuplicateCandidateLead[], field: DuplicateField): DuplicateGroup[] {
  const groups = new Map<string, Set<string>>();
  for (const lead of leads) {
    for (const key of duplicateKeys(lead, field)) {
      const set = groups.get(key) ?? new Set<string>();
      set.add(lead.id);
      groups.set(key, set);
    }
  }
  return [...groups].filter(([, ids]) => ids.size >= 2)
    .map(([key, ids]) => ({ key, leadIds: [...ids].sort() }))
    .sort((a, b) => b.leadIds.length - a.leadIds.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ── historical ownership ──────────────────────────────────────────────────────

/** An owner change. `undefined` = the id was recorded but cannot be resolved to a person (history genuinely missing). */
export interface OwnerChange { at: Date; fromId: string | null | undefined; toId: string | null | undefined }

/** "Owner changed from <id|unassigned> to <id>" — the message the ownership recorder (and the standalone CRM) writes. */
export function parseOwnerChangeMessage(message: string | null | undefined): { from: string; to: string } | null {
  const match = /^Owner changed from (\S+) to (\S+)\s*$/.exec((message ?? '').trim());
  return match ? { from: match[1], to: match[2] } : null;
}

/**
 * The owner at the moment of a stage change, from the lead's owner-change trail:
 *   - the latest change at or before the moment: its new owner;
 *   - else the first change after it: its previous owner;
 *   - else no change was ever recorded, so the owner has not changed since the lead was created: the current owner (every Apex
 *     owner change writes this trail in the same transaction, so an empty trail is evidence, not a guess).
 * `known: false` when the trail names an owner that cannot be resolved, or the lead has no owner at all: shown as "Not recorded".
 */
export function ownerAt(changes: readonly OwnerChange[], at: Date, currentOwnerId: string | null): { ownerId: string | null; known: boolean } {
  let prior: OwnerChange | undefined;
  let next: OwnerChange | undefined;
  for (const change of changes) {
    if (change.at.getTime() <= at.getTime()) { if (!prior || change.at >= prior.at) prior = change; }
    else if (!next || change.at < next.at) next = change;
  }
  const id = prior ? prior.toId : next ? next.fromId : currentOwnerId;
  return id ? { ownerId: id, known: true } : { ownerId: null, known: false };
}

// ── stage-change rows ─────────────────────────────────────────────────────────

export interface TimestampRow { key: string; label: string; lastAt: Date | null }

/**
 * From Last Updated Date ordering: ascending = oldest first, descending = newest first. Rows without a timestamp (no qualifying
 * change) always come last, then ties by label and key, so the order never changes between requests.
 */
export function compareByTimestamp(direction: 'asc' | 'desc') {
  return (a: TimestampRow, b: TimestampRow) => {
    if (!a.lastAt !== !b.lastAt) return a.lastAt ? -1 : 1;
    if (a.lastAt && b.lastAt && a.lastAt.getTime() !== b.lastAt.getTime()) {
      const diff = a.lastAt.getTime() - b.lastAt.getTime();
      return direction === 'asc' ? diff : -diff;
    }
    return collator.compare(a.label, b.label) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  };
}

/** Configured stages first (zeros kept), then any other stage the data holds. */
export function configuredStagesWith(extra: Iterable<string>): string[] {
  const configured = [...ANALYTICS_STAGES] as string[];
  const others = [...new Set(extra)].filter((stage) => stage && !configured.includes(stage)).sort((a, b) => collator.compare(a, b));
  return [...configured, ...others];
}

// ── sources ───────────────────────────────────────────────────────────────────

export const NO_SOURCE = 'No source';

/** A lead's source groups (canonical comma-separated representation); a lead without one belongs to "No source". */
export function sourceGroups(value: string | null | undefined): Array<{ key: string; label: string }> {
  const list = sourcesOf(value).filter((source) => isMeaningful(source));
  return (list.length ? list : [NO_SOURCE]).map((label) => ({ key: label.toLocaleLowerCase('en-US'), label }));
}

/** Whether a lead's sources include one of the selected sources (case-insensitive). Empty selection = every lead. */
export function sourceMatcher(selected: readonly string[] | undefined) {
  const wanted = new Set((selected ?? []).map((source) => source.trim().toLocaleLowerCase('en-US')).filter(Boolean));
  return {
    any: wanted.size === 0,
    wanted,
    matches: (value: string | null | undefined) => wanted.size === 0 || sourceGroups(value).some((group) => wanted.has(group.key)),
  };
}


/**
 * The Activity Type choices of every report filter: exactly the types of the Add Activity pop-up, in its order (owner 2026-12-19). Keep
 * in step with ADD_ACTIVITY_TYPES in the leads ActivityModal (a unit test compares the two).
 */
export const REPORT_ACTIVITY_TYPES: readonly string[] = [
  'Call', 'Ringing / No Response', 'Meeting Set', 'Disconnected', 'Email', 'SMS / WhatsApp', 'LinkedIn Text',
  'Closed → Not Interested', 'Closed → Irrelevant', 'Closed → Wrong Number', 'Hold → Call in Future', 'Requirement Received',
  'Hold → No Response', 'Closed → No Response',
];

/**
 * The choices under "Other" in Lead Follow-up Analysis and Leads with No Contact (owner 2026-12-19): the names those filters offered before
 * the Add Activity list and that no current choice finds. Offered only where a record carries them.
 */
export const OTHER_ACTIVITY_TYPES: readonly string[] = [
  'Reconnected', 'Campaign Response', 'Demo', 'Site Visit', 'Follow-up', 'Proposal', 'Quotation', 'Deal Update', 'Lead Updated', 'Contact Details Incorrect',
];

const isReportActivityType = typeMatcher(REPORT_ACTIVITY_TYPES);
/** Which of the previous names (a kind of work) a current choice sits under. */
const kindOfType = (type: string): ActivityKind => (/^(Closed|Hold) →/.test(type) ? 'stage-change' : type === 'Requirement Received' ? 'requirement' : 'activity');

/**
 * The Activity Report's Activity Type filter: current types, the previous names under "Other" (kinds of work), or both (owner 2026-12-19).
 * Nothing picked counts everything. One list alone counts exactly what it names. With both, an entry counts when its type or its kind is
 * ticked, except that an unticked type stays out while other types of the same kind are ticked: with everything ticked but Call, calls are
 * left out even though "Add Activity" is ticked.
 */
export function activitySelection(types: readonly string[] | undefined, kinds: readonly string[] | undefined) {
  const typed = Boolean(types?.length);
  const picked = new Set(kinds ?? []);
  const any = typed || picked.size > 0;
  const ofType = typeMatcher(types);
  const typedKinds = new Set(typed ? types!.map(kindOfType) : []);
  return {
    /** Whether records of this kind can count at all (what has to be read). */
    reads: (kind: ActivityKind) => !any || picked.has(kind) || typedKinds.has(kind) || (typed && kind === 'activity'),
    /** `name`: the entry's activity type, or the reason choice of a move to Closed or Hold; null when it has none. */
    counts: (kind: ActivityKind, name: string | null) => {
      if (!any) return true;
      if (typed && name && ofType(name)) return true;
      if (!picked.has(kind)) return false;
      return !(typedKinds.has(kind) && name && isReportActivityType(name));
    },
  };
}

// ── Lead Stage Change Report (owner 2026-12-09) ───────────────────────────────

/** The stage order of the Stage From → To filter: Created first, then the levels, then Hold, Closed and Invalid. */
export const STAGE_ORDER: readonly string[] = [
  'Created', 'Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2', 'Level 3', 'Level 3(A)',
  'Level 4', 'Level 4(A)', 'Level 4(B)', 'Level 5', 'Level 6', 'Hold', 'Closed', 'Invalid',
];

/**
 * The stages between From and To, both included. Several ticks on one side: the lowest From and the highest To (owner 2026-12-09).
 * An empty side is open (the first or the last stage). Null = no stage filter. A To before the From selects nothing.
 */
export function stageRange(from: readonly string[] | undefined, to: readonly string[] | undefined): Set<string> | null {
  const index = (stages: readonly string[] | undefined) => (stages ?? []).map((stage) => STAGE_ORDER.indexOf(stage)).filter((i) => i >= 0);
  const fromIdx = index(from);
  const toIdx = index(to);
  if (!fromIdx.length && !toIdx.length) return null;
  const low = fromIdx.length ? Math.min(...fromIdx) : 0;
  const high = toIdx.length ? Math.max(...toIdx) : STAGE_ORDER.length - 1;
  return new Set(STAGE_ORDER.slice(low, high + 1));
}

export interface StageMove { previousStage: string; newStage: string; occurredAt: Date }

/**
 * A lead's stage just before `at`, from its stage changes: the new stage of the latest change before it; else the previous stage of
 * the first change after it; else (no change recorded) the current stage.
 */
export function stageAt(moves: readonly StageMove[], at: Date, currentStage: string): string {
  let prior: StageMove | undefined;
  let next: StageMove | undefined;
  for (const move of moves) {
    if (move.occurredAt.getTime() < at.getTime()) { if (!prior || move.occurredAt >= prior.occurredAt) prior = move; }
    else if (!next || move.occurredAt < next.occurredAt) next = move;
  }
  return (prior ? prior.newStage : next ? next.previousStage : currentStage).trim();
}

/** The stages column: configured stages in STAGE_ORDER, then any other stage, only those with a count (owner: 0 is not shown). */
export function stageCounts(counts: ReadonlyMap<string, number>): Array<{ stage: string; count: number }> {
  const rank = (stage: string) => { const i = STAGE_ORDER.indexOf(stage); return i < 0 ? STAGE_ORDER.length : i; };
  return [...counts].filter(([, count]) => count > 0).sort(([a], [b]) => rank(a) - rank(b) || collator.compare(a, b)).map(([stage, count]) => ({ stage, count }));
}

// ── Leads with Incomplete Information (owner 2026-12-09) ──────────────────────

/** The data fields of Add Lead, in its order. The Data Fields filter picks which ones count; a lead is listed when any picked one is missing. */
export const LEAD_DATA_FIELDS = [
  ['company', 'Company Name'], ['poc', 'POC'], ['email', 'Email'], ['phone', 'Phone'], ['linkedin', 'LinkedIn'], ['companySize', 'Company Size'],
  ['headquarters', 'Headquarters'], ['location', 'Location'], ['designation', 'Designation'], ['leadSource', 'Lead Source'],
] as const;
export type LeadDataField = (typeof LEAD_DATA_FIELDS)[number][0];
export const LEAD_DATA_FIELD_KEYS = LEAD_DATA_FIELDS.map(([key]) => key) as readonly LeadDataField[];

export interface LeadDataInput extends IncompleteInput { company?: string | null; poc?: string | null; linkedin?: string | null; headquarters?: string | null }

/** The labels of the picked fields (all when none are picked) that the lead is missing, in Add Lead order. */
export function missingDataFields(lead: LeadDataInput, picked?: readonly string[] | null): string[] {
  const wanted = picked?.length ? new Set(picked) : null;
  const present: Record<LeadDataField, boolean> = {
    company: isMeaningful(lead.company),
    poc: isMeaningful(lead.poc),
    email: isMeaningful(lead.email),
    phone: isMeaningful(lead.phone) || isMeaningful(lead.alternatePhone) || Boolean(lead.indexedPhones?.some((value) => isMeaningful(value))),
    linkedin: isMeaningful(lead.linkedin),
    companySize: isMeaningful(lead.companySize),
    headquarters: isMeaningful(lead.headquarters),
    location: isMeaningful(lead.location),
    designation: isMeaningful(lead.designation),
    leadSource: sourcesOf(lead.leadSource).some((source) => isMeaningful(source)),
  };
  return LEAD_DATA_FIELDS.filter(([key]) => (!wanted || wanted.has(key)) && !present[key]).map(([, label]) => label);
}

// ── activity names (owner 2026-12-11) ───────────────────────────────────────────

const STAGE_CHANGE_ACTIVITY_TYPES: ReadonlySet<string> = new Set(['Status Changed', 'Stage Change']);

/** Whether an activity-log type records a stage change. */
export function isStageChangeType(type: string | null | undefined): boolean {
  return STAGE_CHANGE_ACTIVITY_TYPES.has((type ?? '').trim());
}

/**
 * How a report names an activity (owner 2026-12-11): a stage change names both stages, "Stage Change (Level 1) → Closed"; an entry with
 * no previous stage recorded reads "Stage Change → Closed". Every other activity keeps its own name.
 */
export function activityName(type: string | null | undefined, previousStage?: string | null, newStage?: string | null): string {
  const name = (type ?? '').trim();
  if (name === 'Owner Changed') return 'Change Owner'; // the name people see (owner 2026-12-17); the stored name stays
  if (!isStageChangeType(name)) return name;
  const before = (previousStage ?? '').trim();
  const after = (newStage ?? '').trim();
  if (!after) return 'Stage Change';
  return before ? `Stage Change (${before}) → ${after}` : `Stage Change → ${after}`;
}

/**
 * The first contact on a lead (owner 2026-12-10): the first real work after it was created, by anyone. A genuine stage change to any
 * stage counts, and so does an activity added while the lead stays at Created. The creation, owner changes, lead edits, merges and
 * other entries the system writes for itself do not.
 */
export function isFirstContactEntry(row: { activityType: string; previousStage?: string | null; newStage?: string | null }, isManual: (type: string) => boolean): boolean {
  if (isStageChangeType(row.activityType)) {
    const before = (row.previousStage ?? '').trim();
    const after = (row.newStage ?? '').trim();
    return Boolean(before && after && before !== after);
  }
  return isManual(row.activityType);
}

/** A duration as "2d 3h", "5h 20m" or "45m" (under a minute: "0m"). */
export function formatDuration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${mins}m`;
  return `${mins}m`;
}
