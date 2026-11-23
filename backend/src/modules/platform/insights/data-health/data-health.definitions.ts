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

// ── Statuses read from the existing tables (confirmed in schema.prisma) ─────

/** UserSetupIssue / PolicyHealthIssue statuses that are still open (user-setup-issues.service.ts uses the same pair). */
export const OPEN_SETUP_ISSUE_STATUSES = ['OPEN', 'ACKNOWLEDGED'] as const;

/** Pending statuses of each review-queue source (review-queue.service.ts pendingItems + item()). */
export const PENDING_LEAVE_STATUS = 'PENDING';

/**
 * Leave approved but whose review step was never finished: status APPROVED,
 * approval stage not COMPLETE (leave.definitions.ts isApprovedAtReviewStep).
 * The attendance evaluator reads only APPROVED + COMPLETE
 * (leave-facts.service.ts), so these days are not recorded as leave (FU6).
 */
export const LEAVE_REVIEW_NOT_FINISHED_WHERE = { status: 'APPROVED', approvalStage: { not: 'COMPLETE' } } as const;
export const PENDING_TRANSFER_STATUS = 'REVIEW_REQUIRED';
export const PENDING_PUNCH_ALERT_STATUS = 'PENDING';
export const PENDING_PROPOSAL_STATUS = 'PENDING';
export const PENDING_LEGAL_HOLD_STATUS = 'REQUESTED';

/** Attendance import statuses that mean the upload hit errors. REVIEW_REQUIRED is not a failure (schema comment). */
export const ERROR_IMPORT_STATUSES = ['HAS_ERRORS', 'FAILED', 'PARTIALLY_APPLIED'] as const;

/** Days back that "Failed uploads" looks at, today included. */
export const UPLOAD_WINDOW_DAYS = 90;

/** How many uploads "Recent uploads" lists. */
export const LAST_UPLOADS = 10;

// ── Missing details ─────────────────────────────────────────────────────────

export type MissingKey =
  | 'JOINING_DATE'
  | 'DEPARTMENT'
  | 'REPORTING_LINE'
  | 'MANAGER_NOT_FOUND'
  | 'SHIFT'
  | 'ATTENDANCE_SETUP'
  | 'SIGN_IN_OFF_NO_END';

export const MISSING_ORDER: MissingKey[] = [
  'JOINING_DATE', 'DEPARTMENT', 'REPORTING_LINE', 'MANAGER_NOT_FOUND', 'SHIFT', 'ATTENDANCE_SETUP', 'SIGN_IN_OFF_NO_END',
];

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

// ── Waiting time ────────────────────────────────────────────────────────────

export type AgeBucket = 'today' | 'oneToThree' | 'fourToSeven' | 'overAWeek';

/** Whole company days between the day an item was raised and today: 0 today, 1-3, 4-7, more than 7. */
export function ageBucket(raisedOn: string, today: string): AgeBucket {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${raisedOn}T00:00:00Z`)) / 86_400_000);
  if (days <= 0) return 'today';
  if (days <= 3) return 'oneToThree';
  if (days <= 7) return 'fourToSeven';
  return 'overAWeek';
}

// ── Uploads ─────────────────────────────────────────────────────────────────

export type UploadState = 'WORKED' | 'ERRORS' | 'WAITING' | 'IN_PROGRESS' | 'CHECK_AGAIN' | 'CANCELLED';

export interface AttendanceBatchRow {
  status: string;
  totalRows: number;
  invalidRows: number;
  conflictRows: number;
  failedRows: number;
}

/** An attendance upload "had errors" when any row was invalid, clashed or failed to apply, or its status says so. */
export function attendanceBatchHadErrors(b: AttendanceBatchRow): boolean {
  return b.invalidRows > 0 || b.conflictRows > 0 || b.failedRows > 0 || (ERROR_IMPORT_STATUSES as readonly string[]).includes(b.status);
}

export function attendanceBatchState(b: AttendanceBatchRow): UploadState {
  if (b.status === 'CANCELLED') return 'CANCELLED';
  if (b.status === 'REVIEW_REQUIRED') return 'CHECK_AGAIN';
  if (['UPLOADING', 'VALIDATING', 'APPLYING'].includes(b.status)) return 'IN_PROGRESS';
  if (attendanceBatchHadErrors(b)) return 'ERRORS';
  if (['READY_FOR_REVIEW', 'APPROVED'].includes(b.status)) return 'WAITING';
  return 'WORKED';
}

/** Rows with errors = invalid + clashing + failed to apply; rows ok = the rest. Null while the file is still being read. */
export function attendanceBatchRows(b: AttendanceBatchRow): { ok: number | null; errors: number | null } {
  if (['UPLOADING', 'VALIDATING'].includes(b.status)) return { ok: null, errors: null };
  const errors = b.invalidRows + b.conflictRows + b.failedRows;
  return { ok: Math.max(0, b.totalRows - errors), errors };
}

/** Rows read from an asset workbook: the sum of its sheets' row counts. Null when the stored shape is not a list of { rows }. */
export function assetBatchRows(sheets: unknown): number | null {
  if (!Array.isArray(sheets)) return null;
  let total = 0;
  for (const s of sheets) {
    const rows = (s as any)?.rows;
    if (typeof rows !== 'number' || !Number.isFinite(rows)) return null;
    total += rows;
  }
  return total;
}

// ── "Open issues" ───────────────────────────────────────────────────────────

export type Fixer = 'HR' | 'ADMIN' | 'MANAGER';

export type ProblemKey =
  | MissingKey
  | 'DAYS_NO_RESULT'
  | 'FORGOT_PUNCH_OUT'
  | 'OTHER_DAYS_TO_CHECK'
  | 'FIX_REQUESTS'
  | 'LEAVE_REQUESTS'
  | 'LEAVE_REVIEW_NOT_FINISHED'
  | 'TRANSFERS'
  | 'LEGAL_HOLDS'
  | 'SETTLEMENT_CHANGES'
  | 'RECORD_RULES'
  | 'PUNCH_ALERTS'
  | 'UPLOAD_ERRORS'
  | 'MONTHS_OPEN'
  | 'PEOPLE_SETUP'
  | 'POLICY_SETUP';

export const PROBLEMS: Record<ProblemKey, { problem: string; fixer: Fixer; pages: string[] }> = {
  JOINING_DATE: { problem: 'People with no joining date', fixer: 'HR', pages: ['Attendance', 'People', 'Leave'] },
  DEPARTMENT: { problem: 'People with no department', fixer: 'HR', pages: ['Every department view'] },
  REPORTING_LINE: { problem: 'People with no manager', fixer: 'HR', pages: ['Manager views', 'Approvals'] },
  MANAGER_NOT_FOUND: { problem: 'Manager typed on the profile is not found', fixer: 'HR', pages: ['Manager views', 'Approvals'] },
  SHIFT: { problem: 'People with no shift', fixer: 'ADMIN', pages: ['Attendance', 'Workday'] },
  ATTENDANCE_SETUP: { problem: 'People with no attendance setup', fixer: 'ADMIN', pages: ['Attendance', 'Leave'] },
  SIGN_IN_OFF_NO_END: { problem: 'People with sign-in off and no end date', fixer: 'HR', pages: ['People', 'Company today'] },
  DAYS_NO_RESULT: { problem: 'Working days with no attendance result', fixer: 'HR', pages: ['Attendance'] },
  FORGOT_PUNCH_OUT: { problem: 'Forgot to punch out', fixer: 'MANAGER', pages: ['Attendance', 'Workday'] },
  OTHER_DAYS_TO_CHECK: { problem: 'Other days the system could not decide', fixer: 'HR', pages: ['Attendance'] },
  FIX_REQUESTS: { problem: 'Attendance fix requests waiting', fixer: 'MANAGER', pages: ['Attendance'] },
  LEAVE_REQUESTS: { problem: 'Leave requests waiting', fixer: 'MANAGER', pages: ['Leave', 'Attendance'] },
  LEAVE_REVIEW_NOT_FINISHED: { problem: 'Leave approved but review not finished', fixer: 'HR', pages: ['Leave', 'Attendance'] },
  TRANSFERS: { problem: 'Department or role moves waiting', fixer: 'ADMIN', pages: ['People', 'Every department view'] },
  LEGAL_HOLDS: { problem: 'Legal hold requests waiting', fixer: 'ADMIN', pages: ['People'] },
  SETTLEMENT_CHANGES: { problem: 'Final settlement changes waiting', fixer: 'ADMIN', pages: ['People'] },
  RECORD_RULES: { problem: 'Record keeping rule changes waiting', fixer: 'ADMIN', pages: ['People'] },
  PUNCH_ALERTS: { problem: 'Punch alerts nobody has looked at', fixer: 'HR', pages: ['Attendance'] },
  UPLOAD_ERRORS: { problem: 'Uploads with errors', fixer: 'HR', pages: ['Attendance', 'Assets'] },
  MONTHS_OPEN: { problem: 'Past months not closed', fixer: 'HR', pages: ['Attendance', 'Payroll'] },
  PEOPLE_SETUP: { problem: 'People setup problems', fixer: 'ADMIN', pages: ['People', 'Attendance', 'Leave'] },
  POLICY_SETUP: { problem: 'Policies that clash or are missing', fixer: 'ADMIN', pages: ['Attendance', 'Leave'] },
};

/** Problems with something to fix, biggest count first; unknown counts last; ties keep the PROBLEMS order. */
export function fixFirst(counts: Partial<Record<ProblemKey, number | null>>) {
  const order = Object.keys(PROBLEMS) as ProblemKey[];
  return order
    .filter((key) => key in counts && counts[key] !== 0)
    .map((key) => ({ key, ...PROBLEMS[key], count: counts[key] ?? null }))
    .sort((a, b) => {
      if (a.count == null || b.count == null) return a.count == null ? (b.count == null ? 0 : 1) : -1;
      return b.count - a.count;
    });
}

// ── Numbers ─────────────────────────────────────────────────────────────────

export const DATA_HEALTH_NUMBERS: NumberDefinition[] = [
  { id: 'peopleMissing', label: 'Incomplete profiles', info: 'Active employees missing a joining date, department, manager, shift or setup.', rule: 'Active people with at least one of: no joining date, no department, no manager, a typed manager nobody matches, no shift while attendance applies, no attendance setup. Also people whose sign-in is switched off and whose employment has no end date: they are left out of the people working here, so they are listed here instead.' },
  { id: 'daysToCheck', label: 'Days to review', info: 'Attendance days this year the system could not decide.', rule: 'Days this year waiting for review, plus past working days with no attendance result for someone attendance applies to.' },
  { id: 'requestsWaiting', label: 'Pending approvals', info: 'Leave, fix, move and exit requests waiting for a decision.', rule: 'Attendance fix requests and leave requests still open, leave approved whose review step was never finished (Attendance does not record it as leave yet), plus department or role moves, legal holds, final settlement changes and record keeping rule changes waiting for a decision. Punch alerts are not requests and are not counted.' },
  { id: 'uploadErrors', label: 'Failed uploads', info: 'Attendance uploads in the last 90 days with rows that had errors.', rule: 'Attendance uploads in the last 90 days with rows that were wrong, clashed or did not apply. Asset files with errors are refused and never stored, so none can show here.' },
  { id: 'monthsOpen', label: 'Open months', info: 'Ended months this year that HR has not closed, out of ended months.', rule: 'Months of this year that have ended and that HR has not closed, out of months that have ended. The current month is not counted.' },
  { id: 'setupProblems', label: 'Setup issues', info: 'Open people and policy setup problems.', rule: 'Open people setup problems plus open policy problems (two policies at once, a gap, or none at all).' },
];

export const DATA_HEALTH_DEFINITIONS = {
  numbers: DATA_HEALTH_NUMBERS,
  status: 'PROPOSED' as const,
};

// ── Night Blue dashboard (one layout, six KPIs, six charts) ──────────────────
//
// Status: PROPOSED, awaiting owner approval (new definitions, 21 Nov 2026).
// "People Missing Details" and "Months Not Closed" keep the rules above
// (missingDetails; H10). The other four counts and every flag rule are new.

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

/** Department filter value meaning "people with no department" (the "No department" option). */
export const NO_DEPARTMENT_FILTER = 'none';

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
    rule: 'The same rule as "Incomplete profiles" above (missingDetails), plus people whose sign-in is off and whose employment has no end date.',
  },
  {
    id: 'monthsNotClosed',
    label: 'Months Not Closed',
    info: 'Ended months of the year that HR has not closed.',
    rule: 'The same rule as "Open months" above: ended months of the chosen year whose month close is not final, out of ended months.',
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
  /** People Missing Details is flagged when there are more than this many. */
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
  peopleMissing: 'More than 10 people miss a detail.',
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
  monthsNotClosed: number | null;
  /** Issue total per department (chart 3). */
  departmentIssues: number[];
  /** Chart 5 totals per month, null where the month is not reached. */
  trendTotals: Array<number | null>;
  /** Self-approvals per department (chart 6). */
  departmentSelfApprovals: number[];
}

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
    peopleMissing: input.peopleMissing > r.peopleMissingAbove,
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
