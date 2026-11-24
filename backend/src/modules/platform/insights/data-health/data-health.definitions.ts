/**
 * Dashboard 10 (Data health): every word, number and rule in one place, plus
 * the small pure functions that apply them.
 *
 * The data-health service reads rows and adds up what these functions
 * answer, so changing a rule here changes the count, and the rule text sent
 * to the page is the same text this file holds.
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */
import type { NumberDefinition } from '../attendance/attendance.definitions';

// ── Missing details ─────────────────────────────────────────────────────────

export type MissingKey =
  | 'JOINING_DATE'
  | 'DEPARTMENT'
  | 'REPORTING_LINE'
  | 'MANAGER_NOT_FOUND'
  | 'SHIFT'
  | 'ATTENDANCE_SETUP'
  | 'PROBATION_STATUS'
  | 'SIGN_IN_OFF_NO_END';

/*
 * SIGN_IN_OFF_NO_END ("Sign-in off, no end date" on the page): the rule is
 * shared with People (../shared/sign-in-off.ts). People leaves these people
 * out of "people work here", so they are listed here instead of being dropped
 * silently. Only this reason is given for them: the other details are
 * checked for active people only.
 */

export interface PersonFacts {
  joiningDate: Date | null;
  departmentId: string | null;
  /** True when any reporting line covers the person (see hasReportingLine). */
  hasReportingLine: boolean;
  /** True when typed manager or team-lead text is present and matches nobody. */
  managerTextUnmatched: boolean;
  /** True when an attendance profile is in effect now or starts later with no end. */
  hasAttendanceSetup: boolean;
  /** True when the profile in effect now requires attendance and names no shift. */
  requiredWithoutShift: boolean;
  /** True when the employment period covering today records a probation status (shared rule, ../shared/probation.ts). */
  probationRecorded: boolean;
}

/** The details one active person is missing, in a fixed order. */
export function missingDetails(p: PersonFacts): MissingKey[] {
  const out: MissingKey[] = [];
  if (!p.joiningDate) out.push('JOINING_DATE');
  if (!p.departmentId) out.push('DEPARTMENT');
  if (!p.hasReportingLine) out.push('REPORTING_LINE');
  if (p.managerTextUnmatched) out.push('MANAGER_NOT_FOUND');
  if (p.requiredWithoutShift) out.push('SHIFT');
  if (!p.hasAttendanceSetup) out.push('ATTENDANCE_SETUP');
  if (!p.probationRecorded) out.push('PROBATION_STATUS');
  return out;
}

/** Lower-cased, trimmed; empty text is no text. */
export function normaliseText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Typed manager text (User.reportingManager / User.teamLeadName) is meant to
 * hold an employee ID. Older rows may hold an email or a name. It is "not
 * found" when it is not empty and matches no person's employee ID, email or
 * name (trimmed, case ignored). The text itself is never sent to the page.
 */
export function managerTextUnmatched(texts: Array<string | null | undefined>, known: Set<string>): boolean {
  return texts.some((t) => {
    const n = normaliseText(t);
    return n !== '' && !known.has(n);
  });
}

export interface AssignmentRow {
  scope: string;
  role: string;
  subjectUserId: string | null;
  departmentId: string | null;
}

/**
 * A person has a reporting line when any of these holds now:
 *  1. an active hierarchy assignment covers them, by the same rule the
 *     system uses for its HIERARCHY_MISSING setup issue
 *     (user-setup-issues.service.ts detect): one for them, one for their
 *     department, or a company-wide manager; the assignee must be active;
 *  2. an organisation reporting line names them as the subject;
 *  3. their typed team-lead or manager text is the employee ID of an active
 *     person (the Hierarchy page draws such lines too).
 */
export function hasReportingLine(
  person: { id: string; departmentId: string | null; teamLeadName: string | null; reportingManager: string | null },
  assignments: AssignmentRow[],
  orgLineSubjects: Set<string>,
  activeEmployeeIds: Set<string>,
): boolean {
  const covered = assignments.some(
    (a) =>
      (a.scope === 'EMPLOYEE' && a.subjectUserId === person.id) ||
      (a.scope === 'DEPARTMENT' && person.departmentId != null && a.departmentId === person.departmentId) ||
      (a.scope === 'COMPANY' && a.role === 'MANAGER'),
  );
  if (covered) return true;
  if (orgLineSubjects.has(person.id)) return true;
  return [person.teamLeadName, person.reportingManager].some((t) => {
    const v = (t ?? '').trim();
    return v !== '' && activeEmployeeIds.has(v);
  });
}

// ── Night Blue dashboard (one layout, six KPIs, six charts) ──────────────────
//
// Status: PROPOSED, awaiting owner approval (new definitions, 21 Nov 2026).
// "People Missing Details" keeps the rule above (missingDetails) and "Months
// Not Closed" the month-close rule (H10). The other four counts and every
// flag rule are new.

/** KPI keys of the Night Blue data health dashboard, in hero order. */
export const DATA_HEALTH_KPI_KEYS = [
  'ticketsMissingFields',
  'selfApprovals',
  'longTimers',
  'slowReviews',
  'peopleMissing',
  'monthsNotClosed',
] as const;
export type DataHealthKpiKey = (typeof DATA_HEALTH_KPI_KEYS)[number];

/** Chart keys of the Night Blue data health dashboard, in slot order 1-6. */
export const DATA_HEALTH_CHART_KEYS = [
  'issuesByMonth',
  'issuesByType',
  'issuesByDepartment',
  'ticketsVsIssues',
  'openIssuesTrend',
  'selfApprovalsByDepartment',
] as const;
export type DataHealthChartKey = (typeof DATA_HEALTH_CHART_KEYS)[number];

/** Issue types tied to a person, so to a department. Months Not Closed is company-wide. */
export const PERSON_ISSUE_KEYS = ['ticketsMissingFields', 'selfApprovals', 'longTimers', 'slowReviews', 'peopleMissing'] as const;
export type PersonIssueKey = (typeof PERSON_ISSUE_KEYS)[number];

/** Ticket statuses that are still open work (not DONE, not CLOSED). */
export const OPEN_TICKET_STATUSES = ['PENDING_APPROVAL', 'OPEN', 'IN_PROGRESS', 'REVIEW'] as const;

/**
 * Owner type of the work timers counted as ticket hours: ASSIGNEE rows with
 * countsAsWork = true (TicketLedgerService.getEmployeeWorkSecondsMany,
 * ticket-ledger.service.ts:478-493).
 */
export const TIMER_OWNER_TYPE = 'ASSIGNEE';

/** "Pending Approval" (owner definition): status REVIEW with no finished review (latest cycle has no decision). */
export const PENDING_APPROVAL_STATUS = 'REVIEW';

/** A review waiting for a decision for MORE than this many days is "over 2 days". Exactly 2 days is not. */
export const REVIEW_WAIT_DAYS = 2;

/**
 * Fields an open ticket should carry (proposed). Project is not one of them:
 * a ticket with no project is allowed and shown as "No project" (owner
 * decision, 21 Nov 2026).
 */
export type TicketFieldKey = 'ASSIGNEE' | 'DEPARTMENT' | 'WORK_TYPE' | 'ESTIMATE';

export const TICKET_FIELD_LABELS: Record<TicketFieldKey, string> = {
  ASSIGNEE: 'No assignee',
  DEPARTMENT: 'No department',
  WORK_TYPE: 'No work type',
  ESTIMATE: 'No estimate',
};

export interface TicketFieldFacts {
  assignedToId: string | null;
  /** Rows in ticket_assignees (a ticket may be shared without a main assignee). */
  assigneeCount: number;
  departmentId: string | null;
  taskTypeId: string | null;
  estimatedMinutes: number | null;
  estimatedTime: number | null;
}

/** The fields one open ticket is missing, in a fixed order. */
export function ticketMissingFields(t: TicketFieldFacts): TicketFieldKey[] {
  const out: TicketFieldKey[] = [];
  if (!t.assignedToId && t.assigneeCount === 0) out.push('ASSIGNEE');
  if (!t.departmentId) out.push('DEPARTMENT');
  if (!t.taskTypeId) out.push('WORK_TYPE');
  if (t.estimatedMinutes == null && t.estimatedTime == null) out.push('ESTIMATE');
  return out;
}

/**
 * Self-approval (owner definition): the reviewer of the ticket's LATEST
 * review cycle is the assignee. The cycle's own assignee is used; when the
 * cycle names none, the ticket's assignee. No reviewer recorded: not a
 * self-approval.
 */
export function isSelfApproval(cycle: { reviewerId: string | null; assigneeId: string | null }, ticketAssigneeId: string | null): boolean {
  const assignee = cycle.assigneeId ?? ticketAssigneeId;
  return cycle.reviewerId != null && assignee != null && cycle.reviewerId === assignee;
}

/** True when a review waiting since `since` has waited MORE than REVIEW_WAIT_DAYS at `at`. */
export function isSlowReview(since: Date, at: Date): boolean {
  return at.getTime() - since.getTime() > REVIEW_WAIT_DAYS * 86_400_000;
}

/** Text of the Night Blue dashboard: label (on screen), info (the "i"), rule (how it is counted). */
export const DATA_HEALTH_DASHBOARD_NUMBERS: NumberDefinition[] = [
  {
    id: 'ticketsMissingFields',
    label: 'Tickets Missing Fields',
    info: 'Open tickets with no assignee, department, work type or estimate.',
    rule: 'Tickets not DONE or CLOSED missing at least one of: an assignee (main or shared), a department, a work type, an estimate. A missing project is not counted. A ticket belongs to its assignee, or to its creator when it has none.',
  },
  {
    id: 'selfApprovals',
    label: 'Self-approvals',
    info: 'Tickets whose latest review was done by the assignee.',
    rule: "Tickets whose latest review cycle names a reviewer who is that cycle's assignee (the ticket's assignee when the cycle names none), dated in the chosen year by the review end, else its start.",
  },
  {
    id: 'longTimers',
    label: 'Timers Over 10 Hours',
    info: 'Work timers running now for more than 10 hours.',
    rule: 'Assignee work timers (counted as work) still running now and started more than LONG_RUNNING_TIMER_HOURS (10, insights-shared.definitions.ts) hours ago. Exactly 10 hours is not counted.',
  },
  {
    id: 'slowReviews',
    label: 'Reviews Over 2 Days',
    info: 'Tickets waiting for review for more than 2 days.',
    rule: 'Pending Approval tickets (status REVIEW, latest review cycle with no decision) waiting more than 2 days since the review started (the cycle start, else the ticket review start, else the submit time). Exactly 2 days is not counted; a ticket with none of these dates is not counted.',
  },
  {
    id: 'peopleMissing',
    label: 'People Missing Details',
    info: 'Active people missing a joining date, department, manager, shift or setup.',
    rule: 'Active people with at least one of: no joining date, no department, no manager, a typed manager nobody matches, no shift while attendance applies, no attendance setup, no probation status on the employment period covering today (missingDetails). Also people whose sign-in is switched off and whose employment has no end date.',
  },
  {
    id: 'monthsNotClosed',
    label: 'Months Not Closed',
    info: 'Ended months of the year that HR has not closed.',
    rule: 'Ended months of the chosen year whose month close is not final (CLOSED_MONTH_STATUSES), out of ended months. The current month is not counted.',
  },
];

export const DATA_HEALTH_CHART_TEXT: Record<DataHealthChartKey, { title: string; info: string }> = {
  issuesByMonth: { title: 'New Data Issues by Month', info: 'Ticket and timer issues by the month they began. People details and months carry no start date and are not drawn.' },
  issuesByType: { title: 'Issues by Type', info: 'The six counts above, side by side.' },
  issuesByDepartment: { title: 'Issues by Department and Type', info: 'Issues tied to a person, by their department. Months Not Closed is company-wide and not drawn.' },
  ticketsVsIssues: { title: 'Tickets vs Issues by Department', info: 'Open tickets against issues tied to a person, one dot per department.' },
  openIssuesTrend: { title: 'Open Issues Trend', info: 'Long timers and slow reviews open at each month end. Other issues keep no history.' },
  selfApprovalsByDepartment: { title: 'Self-approvals by Department', info: 'Self-approvals in the chosen year, by department.' },
};

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval. The thresholds are a first
 * proposal; changing a number here changes the flag everywhere.
 */
export const DATA_HEALTH_FLAG_RULES = {
  /** Tickets Missing Fields is flagged when it is over this share of open tickets. */
  ticketsMissingShareAbove: 0.1,
  /** Self-approvals is flagged when there are more than this many. */
  selfApprovalsAbove: 0,
  /** Timers Over 10 Hours is flagged when there are more than this many. */
  longTimersAbove: 0,
  /** Reviews Over 2 Days is flagged when there are more than this many. */
  slowReviewsAbove: 5,
  /**
   * People Missing Details is flagged when there are more than this many, or when
   * anyone has a headcount gap (HEADCOUNT_GAP_KEYS: no joining date, no probation
   * status, or sign-in off with no end date). The headcount-gap part moved here from
   * People's Headcount and On Probation cards (owner decision, 24 Nov 2026).
   */
  peopleMissingAbove: 10,
  /** Months Not Closed is flagged when more than this many ended months are open (the last one may still be closing). */
  monthsNotClosedAbove: 1,
  /** "Issues by Department and Type" is flagged when a department has more than this many issues. */
  departmentIssuesAbove: 20,
  /** "Self-approvals by Department" is flagged when a department has more than this many. */
  departmentSelfApprovalsAbove: 2,
} as const;

export const DATA_HEALTH_FLAG_TEXT: Partial<Record<DataHealthKpiKey | DataHealthChartKey, string>> = {
  ticketsMissingFields: 'More than 10% of open tickets miss a field.',
  selfApprovals: 'At least one ticket was reviewed by its own assignee.',
  longTimers: 'At least one timer has run for more than 10 hours.',
  slowReviews: 'More than 5 reviews have waited over 2 days.',
  peopleMissing: 'More than 10 people miss a detail, or someone has no joining date, no probation status, or sign-in off with no end date.',
  monthsNotClosed: 'More than one ended month is not closed.',
  issuesByDepartment: 'A department has more than 20 issues.',
  openIssuesTrend: 'Open issues rose at the last month end.',
  selfApprovalsByDepartment: 'A department has more than 2 self-approvals.',
};

export interface DataHealthFlagInput {
  ticketsMissingFields: { value: number; of: number };
  selfApprovals: number;
  longTimers: number;
  slowReviews: number;
  peopleMissing: number;
  /** People Missing Details entries with a headcount gap (any HEADCOUNT_GAP_KEYS). */
  headcountGaps: number;
  monthsNotClosed: number | null;
  /** Issue total per department (chart 3). */
  departmentIssues: number[];
  /** Chart 5 totals per month, null where the month is not reached. */
  trendTotals: Array<number | null>;
  /** Self-approvals per department (chart 6). */
  departmentSelfApprovals: number[];
}

/** The missing details that once flagged People's Headcount and On Probation cards: they now flag People Missing Details. */
export const HEADCOUNT_GAP_KEYS: readonly MissingKey[] = ['JOINING_DATE', 'PROBATION_STATUS', 'SIGN_IN_OFF_NO_END'];

/** Applies DATA_HEALTH_FLAG_RULES. A number that is not known is never flagged. */
export function dataHealthFlags(input: DataHealthFlagInput): Record<DataHealthKpiKey | DataHealthChartKey, boolean> {
  const r = DATA_HEALTH_FLAG_RULES;
  const reached = input.trendTotals.filter((v): v is number => v != null);
  const last = reached[reached.length - 1];
  const before = reached[reached.length - 2];
  const tickets = input.ticketsMissingFields;
  return {
    ticketsMissingFields: tickets.of > 0 && tickets.value > tickets.of * r.ticketsMissingShareAbove,
    selfApprovals: input.selfApprovals > r.selfApprovalsAbove,
    longTimers: input.longTimers > r.longTimersAbove,
    slowReviews: input.slowReviews > r.slowReviewsAbove,
    peopleMissing: input.peopleMissing > r.peopleMissingAbove || input.headcountGaps > 0,
    monthsNotClosed: input.monthsNotClosed != null && input.monthsNotClosed > r.monthsNotClosedAbove,
    issuesByMonth: false,
    issuesByType: false,
    issuesByDepartment: input.departmentIssues.some((n) => n > r.departmentIssuesAbove),
    ticketsVsIssues: false,
    openIssuesTrend: last != null && before != null && last > before,
    selfApprovalsByDepartment: input.departmentSelfApprovals.some((n) => n > r.departmentSelfApprovalsAbove),
  };
}

export const DATA_HEALTH_DASHBOARD_DEFINITIONS = {
  numbers: DATA_HEALTH_DASHBOARD_NUMBERS,
  charts: DATA_HEALTH_CHART_TEXT,
  ticketFields: TICKET_FIELD_LABELS,
  reviewWaitDays: REVIEW_WAIT_DAYS,
  flagRules: DATA_HEALTH_FLAG_RULES,
  status: 'PROPOSED' as const,
};
