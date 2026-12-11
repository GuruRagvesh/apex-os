import {
  ANALYTICS_SYSTEM_ACTIVITY_TYPES,
  LEAD_CREATED_ACTIVITY_TYPES,
  FOLLOWUP_GRACE_MS,
  FOLLOWUP_MISSED_MS,
  FOLLOWUP_OVERDUE_MS,
} from './analytics.constants';


export type FollowupClassification =
  'onTime' | 'completedLate' | 'pending' | 'overdue' | 'missed';

export interface LeadCompletenessInput {
  company?: string | null;
  poc?: string | null;
  designation?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  source?: string | null;
  industry?: string | null;
  serviceInterest?: string | null;
  alternatePhone?: string | null;
  website?: string | null;
  headquarters?: string | null;
  department?: string | null;
  companySize?: string | null;
  technologies?: string[] | null;
  groupOwner?: string | null;
  initialNotes?: string | null;
  leadScore?: number | null;
  tags?: string[] | null;
  customFields?: unknown;
  gender?: string | null;
  age?: number | null;
  customerSegment?: string | null;
  partnerName?: string | null;
  qualificationResult?: string | null;
  branch?: string | null;
  incomeRange?: string | null;
}

function present(value: string | null | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return Boolean(
    normalized && !['-', 'n/a', 'na', 'unknown'].includes(normalized),
  );
}

export function leadInformationCompleteness(
  lead: LeadCompletenessInput,
): number {
  const checks = [
    present(lead.designation),
    present(lead.location),
    present(lead.source),
    present(lead.industry),
    present(lead.serviceInterest),
    present(lead.alternatePhone),
    present(lead.website),
    present(lead.headquarters),
    present(lead.department),
    present(lead.companySize),
    Boolean(lead.technologies?.length),
    present(lead.groupOwner),
    present(lead.initialNotes),
    lead.leadScore !== null && lead.leadScore !== undefined,
    Boolean(lead.tags?.length),
    Boolean(
      lead.customFields &&
      typeof lead.customFields === 'object' &&
      Object.keys(lead.customFields).length,
    ),
    present(lead.gender),
    lead.age !== null && lead.age !== undefined,
    present(lead.customerSegment),
    present(lead.partnerName),
    present(lead.qualificationResult),
    present(lead.branch),
    present(lead.incomeRange),
  ];
  return Math.round(
    (checks.filter(Boolean).length / Math.max(checks.length, 1)) * 100,
  );
}

export function isCompleteLead(lead: LeadCompletenessInput): boolean {
  return leadInformationCompleteness(lead) === 100;
}

export function classifyFollowup(
  dueAt: Date,
  completedAt: Date | null,
  now: Date,
): FollowupClassification {
  const graceAt = dueAt.getTime() + FOLLOWUP_GRACE_MS;
  if (completedAt) {
    return completedAt.getTime() <= graceAt ? 'onTime' : 'completedLate';
  }
  if (now.getTime() >= dueAt.getTime() + FOLLOWUP_MISSED_MS) return 'missed';
  if (now.getTime() >= dueAt.getTime() + FOLLOWUP_OVERDUE_MS) return 'overdue';
  return 'pending';
}

export function isEngagementActivity(activityType: string): boolean {
  return !ANALYTICS_SYSTEM_ACTIVITY_TYPES.has(activityType.trim());
}

/**
 * Outcomes of a completed call (`CALL_OUTCOMES`) that mean a two-way conversation happened (approved 2026-11-25). "Callback
 * requested" is not one: the person may only have reached a gatekeeper. Unknown or missing outcomes are never connected, and
 * the lead's stage is never consulted.
 */
export const CONNECTED_CALL_OUTCOMES: ReadonlySet<string> = new Set(['connected', 'not interested', 'converted to meeting']);

/** A completed call (an explicit `Call` activity) whose recorded outcome is an explicit two-way conversation. */
export function isConnectedCall(stageDetails: unknown): boolean {
  if (!stageDetails || typeof stageDetails !== 'object') return false;
  const details = stageDetails as Record<string, unknown>;
  const rawOutcome = details.callOutcome ?? details.outcome;
  if (typeof rawOutcome !== 'string') return false;
  return CONNECTED_CALL_OUTCOMES.has(rawOutcome.trim().toLowerCase());
}

/**
 * Activity types that record a call that took place: `Call` and a `Teams Call` (Add Activity). `Missed Call` and `Call Dropped`
 * are attempts, not completed calls. Scheduled callbacks are follow-ups and stage changes are not calls.
 */
export const COMPLETED_CALL_ACTIVITY_TYPES: ReadonlySet<string> = new Set(['Call', 'Teams Call']);

/** A completed call: an explicit `Call` or `Teams Call` activity. */
export function isCompletedCall(activityType: string): boolean {
  return COMPLETED_CALL_ACTIVITY_TYPES.has(activityType.trim());
}

/**
 * A completed meeting: only an explicit `Meeting` activity logged on the lead. A meeting follow-up is only scheduled, and
 * reaching Level 3 is a stage, so neither counts.
 */
export function isCompletedMeeting(activityType: string): boolean {
  return activityType.trim() === 'Meeting';
}

/**
 * Leads with No Task (owner 2026-12-09, replacing the 2026-11-25 rule). A lead qualifies only when it is still at Created, has no
 * follow-up and no requirement of any status (follow-ups are the CRM's tasks), and has no activity other than the automatic creation
 * event (a stage change is an activity, so a lead moved anywhere, even back to Created, does not qualify). A legacy lead with no creation event and no work at all also qualifies: nothing has been planned or done on it.
 */
export function isLeadWithNoTask(lead: { stage: string; activityTypes: readonly string[]; followupCount: number; requirementCount?: number }): boolean {
  if (lead.stage.trim().toLowerCase() !== 'created') return false;
  if (lead.followupCount > 0 || (lead.requirementCount ?? 0) > 0) return false;
  return lead.activityTypes.every((type) => LEAD_CREATED_ACTIVITY_TYPES.has(type.trim()));
}

export function percentage(numerator: number, denominator: number): number {
  return denominator > 0
    ? Math.round((numerator / denominator) * 1000) / 10
    : 0;
}

export function normalizedCompanyKey(
  companyId: string | null,
  companyName: string,
): string {
  if (companyId) return companyId;
  return companyName.trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
}

/** A lead's creation, in either vocabulary (the standalone CRM's Lead Created or Apex's Created). */
export function isLeadCreation(activityType: string): boolean {
  return LEAD_CREATED_ACTIVITY_TYPES.has(activityType.trim());
}

/** The standalone CRM's deal rule: not Won, Lost, Closed or Cancelled in either the stage or the status. */
export function isActiveDeal(deal: { stage: string; status: string }): boolean {
  return !['Won', 'Lost', 'Closed', 'Cancelled'].includes(deal.stage) && !['Won', 'Lost', 'Closed', 'Cancelled'].includes(deal.status);
}

/** How many information fields a Lead Updated activity added (addedFields as a list or a comma-separated string). */
export function informationAddedCount(stageDetails: unknown): number {
  if (!stageDetails || typeof stageDetails !== 'object') return 0;
  const value = (stageDetails as Record<string, unknown>).addedFields;
  if (Array.isArray(value)) return value.filter((field) => typeof field === 'string').length;
  if (typeof value === 'string') return value.split(',').map((field) => field.trim()).filter(Boolean).length;
  return 0;
}

export function completedFollowupId(stageDetails: unknown): string | null {
  if (!stageDetails || typeof stageDetails !== 'object') return null;
  const value = (stageDetails as Record<string, unknown>).completedFollowupId;
  return typeof value === 'string' ? value : null;
}

/** The person with the highest positive value of the metric, or null. */
export function leader<T extends { personId: string; personName: string }>(people: T[], metric: keyof T) {
  // Ties go to the name A-Z, then the user id, so the same data always names the same leader.
  const sorted = [...people].filter((p) => Number(p[metric] ?? 0) > 0).sort((a, b) => Number(b[metric] ?? 0) - Number(a[metric] ?? 0) || a.personName.localeCompare(b.personName, 'en', { sensitivity: 'base' }) || (a.personId < b.personId ? -1 : a.personId > b.personId ? 1 : 0));
  const person = sorted[0];
  return person ? { personId: person.personId, personName: person.personName, metric: String(metric), value: Number(person[metric] ?? 0) } : null;
}
