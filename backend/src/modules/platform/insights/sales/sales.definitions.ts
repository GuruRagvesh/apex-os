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

// ── Night Blue dashboard (GET /insights/sales/dashboard) ───────────────────

export type SalesKpiKey = 'newLeads' | 'followupsDue' | 'followupsMissed' | 'openDeals' | 'dealsWon' | 'valueWon';
export type SalesChartKey =
  | 'leadsByMonth'
  | 'leadsBySource'
  | 'leadsAndWonByOwner'
  | 'followupsVsWonByOwner'
  | 'valueWonTrend'
  | 'openDealsByStage';

/**
 * The six KPIs and six charts, in SPEC slot order. Labels are the SPEC's
 * short dashboard labels. Every word keeps the meaning of SALES_NUMBERS above;
 * "New Leads" now counts the chosen period (it was always "this month").
 *
 * Status: PROPOSED, awaiting owner approval.
 */
export const SALES_DASHBOARD_KPIS: Array<NumberDefinition & { id: SalesKpiKey }> = [
  { id: 'newLeads', label: 'New Leads', info: 'Leads saved in Apex in the period, whatever their step now.', rule: 'Leads whose stored createdAt falls in the period (company time), whatever their step now.' },
  { id: 'followupsDue', label: 'Follow-ups Due', info: 'Follow-ups set for today. Ones already made today still count.', rule: SALES_NUMBERS[1].rule },
  { id: 'followupsMissed', label: 'Follow-ups Missed', info: SALES_NUMBERS[2].info, rule: SALES_NUMBERS[2].rule },
  { id: 'openDeals', label: 'Open Deals', info: SALES_NUMBERS[3].info, rule: SALES_NUMBERS[3].rule },
  { id: 'dealsWon', label: 'Deals Won', info: SALES_NUMBERS[4].info, rule: SALES_NUMBERS[4].rule },
  { id: 'valueWon', label: 'Value Won', info: SALES_NUMBERS[5].info, rule: SALES_NUMBERS[5].rule },
];

export const SALES_DASHBOARD_CHARTS: Array<{ id: SalesChartKey; title: string; info: string }> = [
  { id: 'leadsByMonth', title: 'Leads by Month', info: 'Leads saved in Apex per month of the year (April to March) that holds the period.' },
  { id: 'leadsBySource', title: 'Leads by Source', info: 'New leads in the period by source as typed. An empty source is "No source".' },
  { id: 'leadsAndWonByOwner', title: 'Leads and Deals Won by Owner', info: 'New leads in the period per owner, A to Z. Deals won: not available yet.' },
  { id: 'followupsVsWonByOwner', title: 'Follow-ups vs Deals Won by Owner', info: 'Not available yet: no deal stores when it was won.' },
  { id: 'valueWonTrend', title: 'Value Won Trend', info: 'Not available yet: no deal stores when it was won.' },
  { id: 'openDealsByStage', title: 'Open Deals by Stage', info: 'Not available yet: no stored deal stage says a deal is open, won or lost.' },
];

/** Why each part that is not shown cannot be worked out from stored rows. */
export const DASHBOARD_NOT_AVAILABLE = {
  followupsMissed: NOT_AVAILABLE.followupsMissed,
  openDeals: 'A deal stage is free text with no list saying which stages are open, won or lost, and no Sales screen saves deals.',
  dealsWon: 'No deal stores when, or whether, it was won.',
  valueWon: 'No deal stores when, or whether, it was won.',
  dealsWonByOwner: 'No deal stores when, or whether, it was won.',
  followupsVsWonByOwner: 'No deal stores when, or whether, it was won.',
  valueWonTrend: 'No deal stores when, or whether, it was won.',
  openDealsByStage: 'A deal stage is free text with no list saying which stages are open, won or lost, and no Sales screen saves deals.',
} as const;

/** The donut keeps at most this many slices; smaller named sources are added up as "Other sources". */
export const SOURCE_SLICES_MAX = 6;
export const OTHER_SOURCES_LABEL = 'Other sources';

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent. A number that is not known is never flagged.
 *
 * Status: PROPOSED, awaiting owner approval. The thresholds are a first proposal.
 */
export const SALES_FLAG_RULES = {
  /** Follow-ups Due is flagged when one owner has MORE than this many follow-ups set for today. */
  followupsDuePerOwnerAbove: 15,
  /** Leads by Source is flagged when MORE than this share of the period's new leads has no source. */
  noSourceShareAbove: 0.25,
  /** Leads and Deals Won by Owner is flagged when MORE than this many of the period's new leads belong to someone who has left. */
  leadsWithLeaverAbove: 0,
} as const;

export const SALES_FLAG_TEXT: Partial<Record<SalesKpiKey | SalesChartKey, string>> = {
  followupsDue: 'One person has more than 15 follow-ups set for today.',
  leadsBySource: 'More than 25% of new leads have no source.',
  leadsAndWonByOwner: 'New leads belong to someone who has left.',
};

export interface SalesFlagInput {
  /** Follow-ups set for today, per owner. */
  followupsDueByOwner: number[];
  newLeads: number;
  noSourceLeads: number;
  /** New leads in the period whose owner has left. */
  leadsWithLeaver: number;
}

/** Applies SALES_FLAG_RULES. Parts that are not available are never flagged. */
export function salesFlags(input: SalesFlagInput): Record<SalesKpiKey | SalesChartKey, boolean> {
  const r = SALES_FLAG_RULES;
  return {
    newLeads: false,
    followupsDue: input.followupsDueByOwner.some((n) => n > r.followupsDuePerOwnerAbove),
    followupsMissed: false,
    openDeals: false,
    dealsWon: false,
    valueWon: false,
    leadsByMonth: false,
    leadsBySource: input.newLeads > 0 && input.noSourceLeads > input.newLeads * r.noSourceShareAbove,
    leadsAndWonByOwner: input.leadsWithLeaver > r.leadsWithLeaverAbove,
    followupsVsWonByOwner: false,
    valueWonTrend: false,
    openDealsByStage: false,
  };
}

export const SALES_DEFINITIONS = {
  numbers: SALES_NUMBERS,
  steps: LEAD_STEPS,
  notAvailable: NOT_AVAILABLE,
  dashboard: { kpis: SALES_DASHBOARD_KPIS, charts: SALES_DASHBOARD_CHARTS, notAvailable: DASHBOARD_NOT_AVAILABLE, flagRules: SALES_FLAG_RULES },
  status: 'PROPOSED' as const,
};
