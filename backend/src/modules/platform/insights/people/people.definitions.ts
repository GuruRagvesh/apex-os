/**
 * Dashboard 06 (People): every word, number and rule in one place, plus the
 * small pure functions that apply them to one person or one exit case.
 *
 * The people service reads rows and adds up what these functions answer, so
 * changing a rule here changes the count, and the rule text sent to the page
 * is the same text this file holds.
 *
 * Sources (confirmed in prisma/schema.prisma and the lifecycle code under
 * modules/core/users):
 *  - EmploymentPeriod (startDate, endDate @db.Date; probationStatus
 *    PROBATION | CONFIRMED | null). Created on hire (users.service.ts:564) and
 *    rehire (users.service.ts:849); closed on resignation separation with the
 *    last working day (employment-continuity.ts:88). Deactivation keeps it open
 *    on purpose (employment-continuity.ts:28: "Reactivate continues the same
 *    employment"), and archive does not close it.
 *  - User.joiningDate / lastWorkingDate: used only for people with no period.
 *  - ExitCase.state: NOTICE_RUNNING, CLEARANCE_IN_PROGRESS, CLEARED are open
 *    (exit.service.ts:21); WITHDRAWN and COMPLETED are closed.
 *  - ExitClearanceItem.status: DONE, WAIVED, NOT_APPLICABLE are settled
 *    (clearance-defaults.ts SETTLED_CLEARANCE); CANCELLED appears only on a
 *    withdrawn case.
 *  - FnfSettlement.state: NOT_STARTED, ON_HOLD_REVIEW_REQUIRED,
 *    READY_FOR_RELEASE, RELEASED, CANCELLED (fnf-rules.ts).
 *  - DepartmentTransfer.status SCHEDULED with effectiveOn: a planned move.
 *
 * There is no probation end date anywhere (User.probationPeriod is free text
 * such as "6 months"), so "Probation ending" cannot be worked out.
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */
import { businessDateOf } from '../insights-period';
import { employmentSpans, signInOffNoEndOnSpans, spanCovering, type EmploymentSpan } from '../shared/sign-in-off';

/** One unbroken stretch of employment, 'yyyy-MM-dd', end inclusive (the last working day). Null end = still employed. */
export type Span = EmploymentSpan;

export interface PeriodRow {
  startDate: Date;
  endDate: Date | null;
}

export interface PersonDates {
  joiningDate: Date | null;
  lastWorkingDate: Date | null;
  employmentPeriods: PeriodRow[];
}

/**
 * The employment spans of one person, or null when there are no dates to go by.
 * The rule lives in ../shared/sign-in-off.ts (employmentSpans), shared with
 * Data health so both pages agree on who is left out:
 *
 *  - With employment periods: each period from its start to its end. An open
 *    period of someone whose profile carries a last working day on or after
 *    the period start ends on that day (the profile field was set without a
 *    resignation case; the separation job sets both together anyway).
 *  - With no period: joining date to last working date (open when there is
 *    no last working date, or when it is before the joining date).
 *  - Neither: null. The person is left out and counted as "no dates".
 *
 * Spans that overlap or touch (the next one starts the day after) are joined,
 * so a rehire that closed an old open period the day before is not a leave
 * and a join.
 */
export const spansOf: (person: PersonDates) => Span[] | null = employmentSpans;

/** Works here on a date: a span covers it. */
export function worksOn(spans: Span[], date: string): boolean {
  return spans.some((s) => s.start <= date && (s.end === null || s.end >= date));
}

/**
 * Sign-in off with no end date: the person is not active and the span that
 * covers the date has no end. Deactivation and archive both switch sign-in
 * off but leave the employment period open, so whether such a person still
 * works here cannot be told. They are left out of "works here" on that date
 * (and counted aside), never guessed. Someone not active whose span has a
 * real end (period end or profile last working day) still counts up to it.
 */
export const isSignInOffNoEnd: (isActive: boolean, spans: Span[], date: string) => boolean = signInOffNoEndOnSpans;

/** Works here on a date and is not a sign-in-off-with-no-end-date case. */
export function countsOn(isActive: boolean, spans: Span[], date: string): boolean {
  return worksOn(spans, date) && !isSignInOffNoEnd(isActive, spans, date);
}

/** Days a span started on, inside [from, to]. */
export function joinedBetween(spans: Span[], from: string, to: string): number {
  return spans.filter((s) => s.start >= from && s.start <= to).length;
}

/** Last working days inside [from, to]. */
export function leftBetween(spans: Span[], from: string, to: string): number {
  return spans.filter((s) => s.end !== null && s.end >= from && s.end <= to).length;
}

/** The span covering a date, or null. */
export const spanOn: (spans: Span[], date: string) => Span | null = spanCovering;

/** ExitCase states that are still open (exit.service.ts:21). */
export const OPEN_EXIT_STATES = ['NOTICE_RUNNING', 'CLEARANCE_IN_PROGRESS', 'CLEARED'] as const;
/** Clearance statuses that count as settled (clearance-defaults.ts SETTLED_CLEARANCE). */
export const SETTLED_CLEARANCE = ['DONE', 'WAIVED', 'NOT_APPLICABLE'] as const;
/** Present only on a withdrawn case; ignored. */
export const IGNORED_CLEARANCE = ['CANCELLED'] as const;

/** The handover step: work handover and knowledge transfer. */
export const HANDOVER_CATEGORIES = ['HANDOVER', 'KNOWLEDGE_TRANSFER'] as const;
/** The assets step. */
export const ASSET_CATEGORIES = ['ASSETS'] as const;

/** The planned-move transfer status. */
export const SCHEDULED_TRANSFER = 'SCHEDULED';

export const PROBATION = 'PROBATION';

/** Joining and leaving list: today and the next 30 days. */
export const AHEAD_DAYS = 30;

export type StepState = 'DONE' | 'OPEN' | 'NONE';
export type FinalPayState = 'NOT_STARTED' | 'ON_HOLD' | 'READY' | 'RELEASED' | 'CANCELLED' | 'NONE';

export interface ClearanceRow {
  category: string;
  status: string;
}

export interface ExitRow {
  state: string;
  lastWorkingDay: Date;
  clearanceItems: ClearanceRow[];
  settlement: { state: string } | null;
}

const settled = (status: string) => (SETTLED_CLEARANCE as readonly string[]).includes(status);
const ignored = (status: string) => (IGNORED_CLEARANCE as readonly string[]).includes(status);

export function isOpenExit(row: Pick<ExitRow, 'state'>): boolean {
  return (OPEN_EXIT_STATES as readonly string[]).includes(row.state);
}

/** Serving notice: an open exit case whose last working day is today or later. */
export function isServingNotice(row: Pick<ExitRow, 'state' | 'lastWorkingDay'>, today: string): boolean {
  return isOpenExit(row) && businessDateOf(row.lastWorkingDay) >= today;
}

/** One step over a set of clearance categories: DONE when every item is settled, OPEN when one is not, NONE when the case has no such item. */
export function stepState(items: ClearanceRow[], categories: readonly string[]): StepState {
  const mine = items.filter((i) => categories.includes(i.category) && !ignored(i.status));
  if (mine.length === 0) return 'NONE';
  return mine.every((i) => settled(i.status)) ? 'DONE' : 'OPEN';
}

/** The other clearance checks (documents, department, access, financial, final documents, archive readiness): settled of all. */
export function otherChecks(items: ClearanceRow[]): { done: number; of: number } {
  const mine = items.filter((i) => ![...HANDOVER_CATEGORIES, ...ASSET_CATEGORIES].includes(i.category as never) && !ignored(i.status));
  return { done: mine.filter((i) => settled(i.status)).length, of: mine.length };
}

export function finalPayState(settlement: { state: string } | null): FinalPayState {
  switch (settlement?.state) {
    case 'NOT_STARTED': return 'NOT_STARTED';
    case 'ON_HOLD_REVIEW_REQUIRED': return 'ON_HOLD';
    case 'READY_FOR_RELEASE': return 'READY';
    case 'RELEASED': return 'RELEASED';
    case 'CANCELLED': return 'CANCELLED';
    default: return 'NONE';
  }
}

/**
 * Exit not finished: an open exit case whose last working day has passed and
 * whose clearance or final pay is still open. Clearance is open when any item
 * is not settled (or the case has no item at all); final pay is open unless
 * it was released. In practice every open case past its last day qualifies:
 * release moves the case to COMPLETED (fnf.service.ts:159).
 */
export function isExitNotFinished(row: ExitRow, today: string): boolean {
  if (!isOpenExit(row) || businessDateOf(row.lastWorkingDay) >= today) return false;
  const items = row.clearanceItems.filter((i) => !ignored(i.status));
  const clearanceOpen = items.length === 0 || items.some((i) => !settled(i.status));
  const payOpen = finalPayState(row.settlement) !== 'RELEASED';
  return clearanceOpen || payOpen;
}

export interface NumberDefinition {
  id: string;
  /** One to three words under the number on screen. */
  label: string;
  /** One line (under 90 characters) shown by the "i" next to the number. */
  info: string;
  /** How it is counted, in plain words. Not shown on screen. */
  rule: string;
}

export const PEOPLE_NUMBERS: NumberDefinition[] = [
  { id: 'worksHere', label: 'Headcount', info: 'People employed on this day. System accounts are never counted.', rule: 'People whose employment record covers today. People with no record are counted from their joining and last working dates; people with neither are left out. People whose sign-in is switched off and who have no end date are left out too. System accounts are never counted.' },
  { id: 'joinedThisMonth', label: 'Joined', info: 'People who started work this month, up to this day.', rule: 'People whose employment started between the 1st of this month and today. Someone who came back the day after leaving is not counted again.' },
  { id: 'leftThisMonth', label: 'Left', info: 'People whose last working day was this month, before this day.', rule: 'People whose last working day was this month, before today.' },
  { id: 'servingNotice', label: 'On notice', info: 'Resigned, last working day is today or later.', rule: 'Open resignations whose last working day is today or later.' },
  { id: 'onProbation', label: 'On probation', info: 'People working today whose record says they are on probation.', rule: 'People working today whose employment record says they are on probation. People with no probation status recorded are not counted.' },
  { id: 'exitsNotFinished', label: 'Exits in progress', info: 'Last working day has passed; clearance or final pay still open.', rule: 'Open resignations whose last working day has passed and whose clearance or final pay is still open.' },
];

export const STEP_WORDS: Record<StepState, string> = { DONE: 'Done', OPEN: 'Open', NONE: 'Not set up' };
export const FINAL_PAY_WORDS: Record<FinalPayState, string> = {
  NOT_STARTED: 'Not started',
  ON_HOLD: 'On hold',
  READY: 'Ready to release',
  RELEASED: 'Released',
  CANCELLED: 'Cancelled',
  NONE: 'Not set up',
};

export const NO_PROBATION_END_NOTE = 'No probation end date is stored for anyone, so when probation ends cannot be worked out.';
export const NOW_ONLY_NOTE = 'This shows things as they are right now, so it is shown for today only.';

// ── Night Blue dashboard (21 Nov 2026) ──────────────────────────────────────
//
// Six KPIs and six charts in the Night Blue layout (GET /insights/people/dashboard).
// The counting rules above (P1 to P13 in DECISIONS.md) are unchanged; what is
// new is listed here. Status: PROPOSED, awaiting owner approval.

export type PeopleKpiKey = 'headcount' | 'joined' | 'left' | 'onProbation' | 'servingNotice' | 'peopleOnThreePlusAccounts';
export type PeopleChartKey =
  | 'joinersLeaversByMonth'
  | 'headcountByDepartment'
  | 'staffTypeByDepartment'
  | 'accountsVsHoursByPerson'
  | 'headcountTrend'
  | 'probationEndingByDepartment';

/**
 * The Department filter's value for "No department" (empty groups, owner
 * decision 21 Nov 2026). It matches the controller's id pattern, and no real
 * department id looks like it.
 */
export const NO_DEPARTMENT_FILTER = 'no-department';

/** Label, "i" line and counting rule per KPI and chart, as the page shows them. */
export const PEOPLE_DASHBOARD_WORDS: Record<PeopleKpiKey | PeopleChartKey, { label: string; info: string; rule: string }> = {
  headcount: { label: 'Headcount', info: 'People employed on the last day counted in the period.', rule: 'Works here (P1, P3) on the last day counted: the period end, or today for a period still running.' },
  joined: { label: 'Joined', info: 'Employment that started in the period, up to the last day counted.', rule: 'Spans starting between the period start and the last day counted (P4). A rehire the day after leaving is not a join.' },
  left: { label: 'Left', info: 'Last working days in the period; today is not counted yet.', rule: 'Span last working days between the period start and the last day counted; when that day is today, only days before it (P4).' },
  onProbation: { label: 'On Probation', info: 'People working today whose record says probation. Today only.', rule: 'P8. Only when the period reaches today: probation history is not stored (P11).' },
  servingNotice: { label: 'Serving Notice', info: 'Open resignations, last working day today or later. Today only.', rule: 'P6. Only when the period reaches today: exit history is not stored (P11).' },
  peopleOnThreePlusAccounts: { label: 'People on 3+ Accounts', info: 'Not available yet: no client account is stored.', rule: 'Not available: the schema has no Account model and nothing links a person to an account.' },
  joinersLeaversByMonth: { label: 'Joiners and Leavers by Month', info: 'Joined and left per month of the year (April to March).', rule: 'P4 and P5, per month of the financial year of the last day counted. Months after it are empty.' },
  headcountByDepartment: { label: 'Headcount by Department', info: 'Headcount split by department (department now).', rule: "Headcount split by User.departmentId (today's department, P12). People with none form 'No department'. Today only." },
  staffTypeByDepartment: { label: 'Staff Type by Department', info: 'Headcount by department and employment type.', rule: "Headcount by department, stacked by User.employmentType (P12; empty = 'No type'). Today only." },
  accountsVsHoursByPerson: { label: 'Accounts vs Hours by Person', info: 'Not available yet: no client account is stored.', rule: 'Not available: needs an Account model linked to people and to ticket hours.' },
  headcountTrend: { label: 'Headcount Trend', info: 'People at the end of each month of the year (April to March).', rule: "P5: people on the month's last day, or on the last day counted for its own month." },
  probationEndingByDepartment: { label: 'Probation Ending by Department', info: 'Not available yet: no probation end date is stored.', rule: 'Not available: EmploymentPeriod has only probationStatus; User.probationPeriod is free text.' },
};

/** Why a card shows "Not available yet" (the same as docs/insights/NOT_AVAILABLE.md). */
export const PEOPLE_NOT_AVAILABLE = {
  peopleOnThreePlusAccounts: 'Needs a client Account model and a link from people to accounts; neither exists.',
  accountsVsHoursByPerson: 'Needs a client Account model linked to people and to ticket hours; neither exists.',
  probationEndingByDepartment: 'Needs a probation end date; EmploymentPeriod stores only probationStatus and User.probationPeriod is free text.',
} as const;

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval. The thresholds are a first
 * proposal; changing a number here changes the flag everywhere.
 */
export const PEOPLE_FLAG_RULES = {
  /** Serving Notice is flagged when it is over this share of headcount. */
  servingNoticeAboveShare: 0.05,
  /** Headcount Trend is flagged when the latest counted month end is down by more than this share from the month before. */
  headcountDropAboveShare: 0.05,
} as const;

export const PEOPLE_FLAG_TEXT: Partial<Record<PeopleKpiKey | PeopleChartKey, string>> = {
  headcount: 'Someone is left out of the headcount: no dates, or sign-in off with no end date.',
  left: 'More people left than joined in the period.',
  onProbation: 'Someone working today has no probation status recorded.',
  servingNotice: 'People serving notice are more than 5% of headcount.',
  headcountByDepartment: 'Someone counted has no department.',
  staffTypeByDepartment: 'Someone counted has no employment type.',
  headcountTrend: 'Headcount fell by more than 5% from one month end to the next.',
};

export interface PeopleFlagInput {
  headcount: number;
  /** People left out of the headcount: no dates, or sign-in off with no end date. */
  leftOut: number;
  joined: number;
  left: number;
  /** Null when the period does not reach today. */
  servingNotice: number | null;
  probationNotRecorded: number | null;
  /** People in the "No department" / "No type" groups; null when the chart is not shown. */
  noDepartment: number | null;
  noType: number | null;
  /** Headcount per month end, in order; null for months ahead. */
  trend: Array<number | null>;
}

/** Applies PEOPLE_FLAG_RULES. A number that is not known is never flagged. */
export function peopleFlags(input: PeopleFlagInput): Record<PeopleKpiKey | PeopleChartKey, boolean> {
  const r = PEOPLE_FLAG_RULES;
  const counted = input.trend.filter((n): n is number => n != null);
  const [before, latest] = counted.slice(-2);
  return {
    headcount: input.leftOut > 0,
    joined: false,
    left: input.left > input.joined,
    onProbation: input.probationNotRecorded != null && input.probationNotRecorded > 0,
    servingNotice: input.servingNotice != null && input.headcount > 0 && input.servingNotice > input.headcount * r.servingNoticeAboveShare,
    peopleOnThreePlusAccounts: false,
    joinersLeaversByMonth: false,
    headcountByDepartment: input.noDepartment != null && input.noDepartment > 0,
    staffTypeByDepartment: input.noType != null && input.noType > 0,
    accountsVsHoursByPerson: false,
    headcountTrend: counted.length >= 2 && before > 0 && before - latest > before * r.headcountDropAboveShare,
    probationEndingByDepartment: false,
  };
}

export const PEOPLE_DEFINITIONS = {
  numbers: PEOPLE_NUMBERS,
  steps: STEP_WORDS,
  finalPay: FINAL_PAY_WORDS,
  dashboard: PEOPLE_DASHBOARD_WORDS,
  flagRules: PEOPLE_FLAG_RULES,
  status: 'PROPOSED' as const,
};
