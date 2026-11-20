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

export const LEAVE_DEFINITIONS = { numbers: LEAVE_NUMBERS, kinds: LEAVE_KIND_LABELS, status: 'PROPOSED' as const };
