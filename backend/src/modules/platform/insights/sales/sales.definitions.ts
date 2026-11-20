/**
 * Dashboard 08 (Sales): every word, number and rule in one place, plus the
 * small pure functions that apply them to one lead or one follow-up.
 *
 * Sources (confirmed in prisma/schema.prisma and modules/business/sales-crm):
 *  - Lead (sales_leads): written by POST /sales-crm/leads, PUT, PATCH bulk,
 *    PATCH :id/owner and POST :id/activities (stage change). The Leads screen
 *    calls these only when NEXT_PUBLIC_SALES_CRM_LEADS_BACKEND_ENABLED is
 *    "true"; otherwise it keeps leads in the browser and nothing is stored.
 *    `leadStage` is free text, never checked against a list (bulk update and
 *    activities store whatever is sent). `leadSource` is free text or empty.
 *  - FollowUp (sales_followups): written by POST :id/followups and by
 *    POST :id/activities when a follow-up date is sent. `followupDate` is a
 *    text field meant to hold 'yyyy-MM-dd', not a date; `followupTime` is text.
 *    `status` is 'Pending' on every row the screens create, and no endpoint
 *    ever changes it: a follow-up cannot be marked done.
 *  - Deal (sales_deals): only POST :id/deals creates one. No screen calls it,
 *    there is no endpoint to change a deal, its `stage` is free text and no
 *    won or closed date is stored. Deal numbers are therefore not shown.
 *
 * Only stored rows are read. The sample leads, follow-ups and deals of the
 * current Sales screens are never read.
 *
 * Status: PROPOSED. Nothing here is an approved measure.
 */
import type { NumberDefinition } from '../attendance/attendance.definitions';

/**
 * The lead steps, in order, exactly as the Leads screen offers them
 * (platforms/business/sales-crm/shared/shared/types/index.ts LeadStage and
 * the settings store's lead_statuses). The settings store also has a second,
 * different list (pipeline_stages: New, Qualification, ...); values from it,
 * and any other text, are grouped under "Other".
 */
export const LEAD_STEPS = [
  'Created',
  'Cold',
  'Level 0',
  'Level 0(A)',
  'Level 1',
  'Level 1(A)',
  'Level 2',
  'Level 3',
  'Level 4',
  'Level 4(A)',
  'Level 5',
  'Level 6',
  'Closed',
  'Invalid',
  'Hold',
] as const;
export const OTHER_STEP = 'Other';

/** The step a stored stage belongs to: exact match (spaces around ignored), else "Other". */
export function leadStep(stage: string | null | undefined): string {
  const text = String(stage ?? '').trim();
  return (LEAD_STEPS as readonly string[]).includes(text) ? text : OTHER_STEP;
}

/** The only follow-up status the screens write. */
export const FOLLOWUP_PENDING = 'Pending';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * A follow-up date as a real 'yyyy-MM-dd' date, or null. Nothing else is
 * read as a date: no other format is guessed.
 */
export function followupDay(value: string | null | undefined): string | null {
  const text = String(value ?? '').trim();
  if (!DATE_RE.test(text)) return null;
  const parsed = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return null;
  return text;
}

/** A follow-up time as 'HH:mm', or null when it is not written that way. */
export function followupTime(value: string | null | undefined): string | null {
  const text = String(value ?? '').trim();
  return TIME_RE.test(text) ? text : null;
}

/** A lead source as typed, or null when empty. */
export function sourceLabel(value: string | null | undefined): string | null {
  const text = String(value ?? '').trim();
  return text ? text : null;
}

export const SALES_NUMBERS: NumberDefinition[] = [
  { id: 'newLeadsThisMonth', label: 'New leads', info: 'Leads saved in Apex this month, whatever their step now.', rule: 'Leads saved in Apex this month, whatever their step now.' },
  { id: 'followupsDueToday', label: 'Follow-ups due', info: 'Follow-ups set for today. Ones already made today still count.', rule: 'Follow-ups set for today on leads saved in Apex. A follow-up cannot be marked done yet, so ones already made today still count.' },
  { id: 'followupsMissed', label: 'Follow-ups missed', info: 'Not available yet: a follow-up cannot be marked done in Apex.', rule: 'Not available yet: a follow-up cannot be marked done in Apex, so a past date does not show it was missed.' },
  { id: 'dealsOpen', label: 'Open deals', info: 'Not available yet: deals are not saved from any Sales screen.', rule: 'Not available yet: deals are not saved from any Sales screen and cannot be moved on.' },
  { id: 'dealsWonThisMonth', label: 'Deals won', info: 'Not available yet: no deal stores when it was won.', rule: 'Not available yet: no deal stores when it was won.' },
  { id: 'wonValueThisMonth', label: 'Value won', info: 'Not available yet: no deal stores when it was won.', rule: 'Not available yet: no deal stores when it was won.' },
];

export const NOT_AVAILABLE = {
  followupsMissed: 'A follow-up cannot be marked done in Apex yet, so a past date does not show it was missed.',
  deals: 'Deals are not saved from any Sales screen yet, and a saved deal cannot be moved on or marked won.',
} as const;

export const DEPARTMENT_NOTE = "Only leads looked after by this department's people are counted.";
export const LEFT_OUT_DATES_NOTE = 'Follow-ups whose date is not written as a plain date are left out of today\'s calls and counted here.';
export const OTHER_STEP_NOTE = 'Other: steps that are not on the Sales step list.';

export const SALES_DEFINITIONS = { numbers: SALES_NUMBERS, steps: LEAD_STEPS, notAvailable: NOT_AVAILABLE, status: 'PROPOSED' as const };
