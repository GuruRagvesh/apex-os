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
