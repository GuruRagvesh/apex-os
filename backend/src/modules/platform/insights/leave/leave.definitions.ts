/**
 * Dashboard 02 (Leave): every word, number and rule in one place, plus the
 * small pure functions that apply them to one leave request.
 *
 * The leave service reads rows and adds up what these functions answer, so
 * changing a rule here changes the count, and the rule text sent to the page
 * is the same text this file holds.
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */

/** The LeaveRequest fields the rules below read. Nothing else. */
export interface LeaveRow {
  id: string;
  userId: string;
  type: string;
  status: string;
  approvalStage: string;
  startDate: Date;
  endDate: Date;
  isHalfDay: boolean;
  submissionMode: string | null;
  evidenceDueOn: Date | null;
  evidenceSubmittedAt: Date | null;
  createdAt: Date;
  paidDays: number | null;
  unpaidDays: number | null;
}

/**
 * Approved = status APPROVED, whatever the approval stage (owner decision,
 * 20 Nov). While the two-step approval chain is switched off (the default),
 * leave.service.ts approve() marks a request APPROVED but leaves its stage at
 * MANAGER_REVIEW; those are real approvals and count here, exactly as
 * LeaveBalanceService.getLeaveBalance counts them.
 */
export const APPROVED_WHERE = { status: 'APPROVED' } as const;

export function isApproved(row: Pick<LeaveRow, 'status' | 'approvalStage'>): boolean {
  return row.status === 'APPROVED';
}

/**
 * Approved, but the approval stage was never marked COMPLETE (a one-step
 * approval while the two-step chain is off, or a row stuck at HR_REVIEW).
 * Leave counts these (FU5). The attendance evaluator does not:
 * leave-facts.service.ts reads only status APPROVED with approvalStage
 * COMPLETE, so these days are not recorded as leave in Attendance (FU6).
 */
export function isApprovedAtReviewStep(row: Pick<LeaveRow, 'status' | 'approvalStage'>): boolean {
  return isApproved(row) && row.approvalStage !== 'COMPLETE';
}

/** Still waiting for a decision. */
export function isPending(row: Pick<LeaveRow, 'status'>): boolean {
  return row.status === 'PENDING';
}

/**
 * How much of one company day a request covers: 0, 0.5 (half-day request) or 1.
 * Leave dates are instants, so the request covers the day when it overlaps the
 * company day [dayStart, nextDayStart). Same window as leave-facts.service.ts.
 */
export function dayCover(row: Pick<LeaveRow, 'startDate' | 'endDate' | 'isHalfDay'>, dayStart: Date, nextDayStart: Date): number {
  const covers = row.startDate.getTime() < nextDayStart.getTime() && row.endDate.getTime() >= dayStart.getTime();
  if (!covers) return 0;
  return row.isHalfDay ? 0.5 : 1;
}

/** Overlaps [start, end) at all. */
export function overlaps(row: Pick<LeaveRow, 'startDate' | 'endDate'>, start: Date, end: Date): boolean {
  return row.startDate.getTime() < end.getTime() && row.endDate.getTime() >= start.getTime();
}

/** Legacy rows have no submissionMode: an EMERGENCY type reads as EMERGENCY (lifecycle-domain.ts deriveLeaveSubmissionMode). */
export function submissionModeOf(row: Pick<LeaveRow, 'submissionMode' | 'type'>): 'STANDARD' | 'EMERGENCY' {
  if (row.submissionMode === 'STANDARD' || row.submissionMode === 'EMERGENCY') return row.submissionMode;
  return row.type === 'EMERGENCY' ? 'EMERGENCY' : 'STANDARD';
}

/**
 * Still owes proof: a proof due date was set (emergency leave) and no proof
 * has arrived. `evidenceSubmittedAt` is stamped with the first evidence file;
 * an evidence row also counts, in case an older row has files but no stamp.
 * Rejected and cancelled requests owe nothing.
 */
export function owesProof(row: Pick<LeaveRow, 'status' | 'evidenceDueOn' | 'evidenceSubmittedAt'>, evidenceFiles: number): boolean {
  if (row.status === 'REJECTED' || row.status === 'CANCELLED') return false;
  return row.evidenceDueOn != null && row.evidenceSubmittedAt == null && evidenceFiles === 0;
}

export type WaitingFor = 'MANAGER' | 'HR' | 'PROOF';

/**
 * Who a pending request waits for. One answer per request, so the three lines
 * add up to the "Pending requests" number:
 *  1. proof first: a pending request that still owes proof cannot be settled
 *     fairly until the document arrives;
 *  2. HR: the request is at the HR stage (approvalStage HR_REVIEW);
 *  3. otherwise the manager (approvalStage MANAGER_REVIEW, and any pending row
 *     whose stage reads otherwise, which would be a data problem).
 */
export function waitingFor(row: Pick<LeaveRow, 'status' | 'approvalStage' | 'evidenceDueOn' | 'evidenceSubmittedAt'>, evidenceFiles: number): WaitingFor {
  if (owesProof(row, evidenceFiles)) return 'PROOF';
  if (row.approvalStage === 'HR_REVIEW') return 'HR';
  return 'MANAGER';
}

export type LeaveKind = 'PLANNED' | 'EMERGENCY' | 'HALF_DAY' | 'COMP_OFF' | 'UNPAID';

/**
 * What kind of leave a request is. One kind per request, first match wins:
 *  1. UNPAID    type UNPAID (asked for as leave without pay);
 *  2. COMP_OFF  type COMP_OFF (comp off used);
 *  3. HALF_DAY  a half-day request of any other type;
 *  4. EMERGENCY submitted as emergency leave (or an old EMERGENCY type row);
 *  5. PLANNED   everything else: paid leave asked for ahead of time.
 * This is what was asked for. Leave later settled as unpaid because the
 * balance ran out stays in its asked-for kind.
 */
export function leaveKind(row: Pick<LeaveRow, 'type' | 'isHalfDay' | 'submissionMode'>): LeaveKind {
  if (row.type === 'UNPAID') return 'UNPAID';
  if (row.type === 'COMP_OFF') return 'COMP_OFF';
  if (row.isHalfDay) return 'HALF_DAY';
  if (submissionModeOf(row) === 'EMERGENCY') return 'EMERGENCY';
  return 'PLANNED';
}

/** Leave types that draw on the paid-leave pool (leave-rules.ts bucketOf). */
export const PAID_POOL_TYPES = ['CASUAL', 'SICK', 'EMERGENCY', 'ANNUAL', 'OTHER'] as const;

/** Whole company days between two business dates (b - a). */
export function daysBetweenDates(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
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

export const LEAVE_NUMBERS: NumberDefinition[] = [
  { id: 'onLeaveToday', label: 'On leave', info: 'People on approved leave today, paid or unpaid. A half day counts as half.', rule: 'People whose approved leave covers today. A half-day leave counts as half. Leave still waiting for approval is not counted.' },
  { id: 'needAnswer', label: 'Pending requests', info: 'Leave requests waiting for a decision, for people you can see.', rule: 'Leave requests still waiting for a decision, for people you can see. The wait is counted from the day the request was sent.' },
  { id: 'leaveDaysThisMonth', label: 'Leave days', info: 'Paid leave days so far this month. A half day counts as half.', rule: 'Paid leave days on past days of this month, from the day records. A half day counts as half.' },
  { id: 'unpaidDaysThisMonth', label: 'Unpaid days', info: 'Unpaid leave days so far this month. A half day counts as half.', rule: 'Unpaid leave days on past days of this month, from the day records. A half day counts as half.' },
  { id: 'offNextWeek', label: 'Off next week', info: 'People with approved leave on any day next week, Monday to Sunday.', rule: 'People with approved leave on any day of next week, Monday to Sunday.' },
  { id: 'owesProof', label: 'Proof pending', info: 'Emergency leave with a document due and no document yet.', rule: 'Emergency leave requests that have a date for the document and no document yet. Rejected and cancelled requests are not counted.' },
];

export const LEAVE_KIND_LABELS: Record<LeaveKind, string> = {
  PLANNED: 'Planned leave',
  EMERGENCY: 'Emergency leave',
  HALF_DAY: 'Half days',
  COMP_OFF: 'Comp off used',
  UNPAID: 'Unpaid leave',
};

// ── Night Blue dashboard (one layout, six KPIs, six charts) ──────────────────

/** KPI keys of the Night Blue leave dashboard, in hero order. */
export const LEAVE_KPI_KEYS = ['onLeaveToday', 'pendingRequests', 'leaveDays', 'unpaidDays', 'offNextWeek', 'avgApprovalTime'] as const;
export type LeaveKpiKey = (typeof LEAVE_KPI_KEYS)[number];

/** Chart keys of the Night Blue leave dashboard, in slot order 1-6. */
export const LEAVE_CHART_KEYS = [
  'byMonth',
  'byType',
  'paidVsUnpaidByDepartment',
  'leaveVsHeadcount',
  'approvalTimeTrend',
  'pendingByDepartment',
] as const;
export type LeaveChartKey = (typeof LEAVE_CHART_KEYS)[number];

/**
 * Department filter value for people with no department (the empty-group
 * rule, insights-shared.definitions.ts EMPTY_GROUP_LABEL). It only narrows.
 */
export const NO_DEPARTMENT_FILTER = 'no-department';

/**
 * Approval time of one request, in hours: from the moment it was sent
 * (createdAt) to its final approval (approvedAt). approvedAt carries the
 * final approval on every approval path (leave.service.ts approve(),
 * leave-settlement.service.ts). Null when the request is not approved or has
 * no approval time stored.
 *
 * Status: NEW definition, PROPOSED, awaiting owner approval.
 */
export function approvalHours(row: { status: string; createdAt: Date; approvedAt: Date | null }): number | null {
  if (row.status !== 'APPROVED' || row.approvedAt == null) return null;
  return Math.max(0, row.approvedAt.getTime() - row.createdAt.getTime()) / 3_600_000;
}

/**
 * The words on the Night Blue dashboard. Status: PROPOSED.
 *
 * "Now" numbers (On Leave Today, Pending Requests, Off Next Week) are as of
 * company today whatever period is picked. The period numbers (Leave Days,
 * Unpaid Days, Avg Approval Time) and the charts follow the Period filter.
 */
export const LEAVE_DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'onLeaveToday', label: 'On Leave Today', info: 'People on approved leave today, paid or unpaid. A half day counts as half.', rule: 'As L1: approved requests covering company today, at most 1 a person, a half day 0.5. Not the period.' },
  { id: 'pendingRequests', label: 'Pending Requests', info: 'Leave requests waiting for a decision now.', rule: "As L4: PENDING requests of people in scope; in the company view the reader's own are left out. Not the period." },
  { id: 'leaveDays', label: 'Leave Days', info: 'Paid leave days in the period, past days only. A half day counts as half.', rule: 'As L7: paidLeave of stored day records from the period start to the earlier of its end and yesterday.' },
  { id: 'unpaidDays', label: 'Unpaid Days', info: 'Unpaid leave days in the period, past days only. A half day counts as half.', rule: 'As L7: unpaidLeave of stored day records over the same days as Leave Days.' },
  { id: 'offNextWeek', label: 'Off Next Week', info: 'People with approved leave on any day next week, Monday to Sunday.', rule: 'As L9: distinct people with approved leave touching next week (the week after company today).' },
  { id: 'avgApprovalTime', label: 'Avg Approval Time', info: 'Average time from sending a request to its final approval.', rule: 'NEW, proposed: approved requests whose approvedAt falls in the period; average of approvedAt minus createdAt.' },
];

export const LEAVE_DASHBOARD_CHARTS: Record<LeaveChartKey, { title: string; info: string }> = {
  byMonth: { title: 'Leave Days by Month', info: 'Paid and unpaid leave days per month of the year that holds the period, from day records.' },
  byType: { title: 'Leave Days by Type', info: 'Approved leave starting in the period, in days, by kind (L8).' },
  paidVsUnpaidByDepartment: { title: 'Paid vs Unpaid Leave Days by Department', info: 'The Leave Days and Unpaid Days of the period, split by department.' },
  leaveVsHeadcount: { title: 'Leave Days vs Headcount by Department', info: 'Paid plus unpaid leave days in the period against active people now, per department.' },
  approvalTimeTrend: { title: 'Approval Time Trend', info: 'Average approval time of requests approved in each month of the year.' },
  pendingByDepartment: { title: 'Pending Requests by Department', info: 'Requests waiting now, by who they wait for (L5), per department.' },
};

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent. A number that is not known is never flagged.
 *
 * Status: PROPOSED, awaiting owner approval. The thresholds are a first
 * proposal; changing a number here changes the flag everywhere.
 */
export const LEAVE_FLAG_RULES = {
  /** On Leave Today is flagged when it is over this share of active headcount in scope. */
  onLeaveTodayAboveShare: 0.2,
  /** Pending Requests is flagged when the oldest request has waited more than this many company days. */
  pendingOldestAboveDays: 3,
  /** Unpaid Days is flagged when it is over this share of paid plus unpaid leave days. */
  unpaidAboveShare: 0.25,
  /** Off Next Week is flagged when it is over this share of active headcount in scope. */
  offNextWeekAboveShare: 0.2,
  /** Avg Approval Time is flagged when it is over this many hours. */
  avgApprovalAboveHours: 48,
  /** "Paid vs Unpaid … by Department" is flagged when any department's unpaid days are over this share of its leave days. */
  departmentUnpaidAboveShare: 0.25,
  /** "Approval Time Trend" is flagged when the latest month with approvals averages over this many hours. */
  trendLatestAboveHours: 48,
  /** "Pending Requests by Department" is flagged when any department has a request waiting more than this many days. */
  departmentPendingOldestAboveDays: 3,
} as const;

export const LEAVE_FLAG_TEXT: Partial<Record<LeaveKpiKey | LeaveChartKey, string>> = {
  onLeaveToday: 'More than 20% of people are on leave today.',
  pendingRequests: 'A request has waited more than 3 days.',
  unpaidDays: 'Unpaid days are over 25% of leave days.',
  offNextWeek: 'More than 20% of people are off next week.',
  avgApprovalTime: 'Approval takes more than 48 hours on average.',
  paidVsUnpaidByDepartment: "A department's unpaid days are over 25% of its leave days.",
  approvalTimeTrend: 'The latest month averages more than 48 hours to approve.',
  pendingByDepartment: 'A department has a request waiting more than 3 days.',
};

export interface LeaveFlagInput {
  onLeaveToday: number;
  offNextWeek: number;
  headcount: number;
  pendingOldestWaitDays: number | null;
  leaveDays: number | null;
  unpaidDays: number | null;
  avgApprovalHours: number | null;
  departments: Array<{ paid: number; unpaid: number }> | null;
  /** In month order; null where a month has no approvals. */
  trendHours: Array<number | null>;
  pendingByDepartment: Array<{ oldestWaitDays: number | null }>;
}

const over = (value: number | null | undefined, limit: number) => value != null && value > limit;
const shareOver = (part: number | null, whole: number | null, share: number) =>
  part != null && whole != null && whole > 0 && part > whole * share;

/** Applies LEAVE_FLAG_RULES. */
export function leaveFlags(input: LeaveFlagInput): Record<LeaveKpiKey | LeaveChartKey, boolean> {
  const r = LEAVE_FLAG_RULES;
  const settled = input.leaveDays != null && input.unpaidDays != null ? input.leaveDays + input.unpaidDays : null;
  const latest = [...input.trendHours].reverse().find((h) => h != null) ?? null;
  return {
    onLeaveToday: shareOver(input.onLeaveToday, input.headcount, r.onLeaveTodayAboveShare),
    pendingRequests: over(input.pendingOldestWaitDays, r.pendingOldestAboveDays),
    leaveDays: false,
    unpaidDays: shareOver(input.unpaidDays, settled, r.unpaidAboveShare),
    offNextWeek: shareOver(input.offNextWeek, input.headcount, r.offNextWeekAboveShare),
    avgApprovalTime: over(input.avgApprovalHours, r.avgApprovalAboveHours),
    byMonth: false,
    byType: false,
    paidVsUnpaidByDepartment: (input.departments ?? []).some((d) => shareOver(d.unpaid, d.paid + d.unpaid, r.departmentUnpaidAboveShare)),
    leaveVsHeadcount: false,
    approvalTimeTrend: over(latest, r.trendLatestAboveHours),
    pendingByDepartment: input.pendingByDepartment.some((d) => over(d.oldestWaitDays, r.departmentPendingOldestAboveDays)),
  };
}

export const LEAVE_DEFINITIONS = {
  numbers: LEAVE_NUMBERS,
  kinds: LEAVE_KIND_LABELS,
  dashboard: LEAVE_DASHBOARD_NUMBERS,
  dashboardCharts: LEAVE_DASHBOARD_CHARTS,
  flagRules: LEAVE_FLAG_RULES,
  status: 'PROPOSED' as const,
};
