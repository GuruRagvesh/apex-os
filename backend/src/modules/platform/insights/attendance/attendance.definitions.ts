/**
 * Dashboard 01 (Attendance): every word, number and rule in one place.
 *
 * The words come from the "01 Attendance · words and rules" board on the
 * design canvas. The status lists below are what the counting code in
 * attendance-day.ts reads, so changing a rule here changes the count, and
 * the rule text sent to the page is the same text this file holds.
 *
 * Status: PROPOSED. The words table is marked "needs your approval" on the
 * canvas. Nothing here is an approved KPI.
 */

/** Days that are not working days for the person. Never "expected". */
export const OFF_STATUSES = ['HOLIDAY', 'WEEKLY_OFF'] as const;

/**
 * Statuses that count as a present day: the attendance console's and the
 * monthly report's rule (report-assembler.ts PRESENT_STATUSES, owner decision
 * 24 Nov 2026). No punch-in time is needed; a day under review never counts.
 */
export const PRESENT_STATUSES = ['PRESENT', 'LATE', 'LATE_EXEMPTED'] as const;

/** Statuses that mean the system could not decide the day. */
export const UNDECIDED_STATUSES = ['MISSING_PUNCH', 'PENDING_REGULARIZATION', 'GEO_MISMATCH', 'FACE_MISSING'] as const;

/** Evaluation state that means a person still has to look at the day. */
export const NEEDS_REVIEW_STATE = 'NEEDS_REVIEW';

/**
 * Calculation reasons that mean approved leave covers the day.
 * PROVISIONAL_EMERGENCY_LEAVE is deliberately absent: it is not approved yet
 * ("Leave still waiting for approval" does not count as leave).
 */
export const APPROVED_LEAVE_REASONS = [
  'APPROVED_PAID_LEAVE',
  'APPROVED_UNPAID_LEAVE',
  'APPROVED_HALF_DAY_LEAVE',
  'APPROVED_PARTIALLY_FUNDED_LEAVE',
  'APPROVED_LEAVE_SETTLEMENT_PENDING',
] as const;

/** Statuses recorded as a missed working day (once the day is settled). */
export const MISSED_STATUSES = ['ABSENT', 'LWP'] as const;

/** Exception flags behind the "Pending approvals" lines. */
export const FORGOT_PUNCH_OUT_FLAG = 'MISSING_PUNCH_OUT';
export const OUTSIDE_OFFICE_FLAG = 'LOCATION_OUTSIDE_GEOFENCE';

/** Fix-request (regularization) statuses that still wait for a decision. Same list as the console's review queue. */
export const OPEN_FIX_REQUEST_STATUSES = ['PENDING', 'STALE_REVIEW_REQUIRED', 'MANAGER_APPROVED'] as const;

/** Month-close statuses that mean "HR has closed the month" (FINALIZED or SENT). Used by dashboard 10 (Data Health). */
export const CLOSED_MONTH_STATUSES = ['FINALIZED', 'SENT'] as const;

export interface WordRule {
  word: string;
  means: string;
  counts: string;
  doesNotCount: string;
}

/** The words-and-rules table, as shown on the canvas. The source of the rules above; read by people, not by code. */
export const ATTENDANCE_WORDS: WordRule[] = [
  { word: 'Expected', means: 'People who should be at work that day', counts: 'Employed on that day, attendance applies to them, and it is a working day for them', doesNotCount: 'People on a holiday or weekly off; system accounts' },
  { word: 'Present', means: 'Has punched in', counts: 'Any punch-in, including people who came late or are working a half day', doesNotCount: 'On leave; no punch' },
  { word: 'Late', means: 'Punched in after start time plus grace', counts: 'Late minutes above zero, even if the lateness is excused', doesNotCount: 'People with no shift set' },
  { word: 'Leave', means: 'Approved leave covers the day', counts: 'Paid and unpaid leave; a half-day leave counts as half a day', doesNotCount: 'Leave still waiting for approval' },
  { word: 'Absent', means: 'Expected, no punch, no leave', counts: 'Today: nobody has heard from them. Past days: checked and recorded as missed', doesNotCount: 'Days nobody has checked yet' },
  { word: 'Absent days', means: 'A working day with no punch and no leave, after checking', counts: 'Days recorded as absent', doesNotCount: 'Days to review' },
  { word: 'Days to review', means: 'A day the system could not decide', counts: 'Missing punch, two leaves on one day, days with no result', doesNotCount: 'Days already settled' },
  { word: 'Days present', means: '"19 of 22 working days"', counts: 'Days in, out of working days the person was expected, shown as two numbers', doesNotCount: 'Shown as a percentage: never' },
  { word: 'Worked', means: 'Time from punch-in to punch-out, minus breaks', counts: 'Closed days only', doesNotCount: 'Days with a missing punch-out' },
  { word: 'Month closed', means: 'HR has closed the month', counts: 'Numbers will not change again', doesNotCount: 'Open months: numbers can still change' },
];

export interface NumberDefinition {
  id: string;
  /** One to three words under the number on screen. */
  label: string;
  /** One line (under 90 characters) shown by the "i" next to the number. */
  info: string;
  /** How it is counted, in plain words. Not shown on screen. */
  rule: string;
}

// ── Night Blue dashboard (one layout, six KPIs, six charts) ──────────────────

/** KPI keys of the Night Blue attendance dashboard, in hero order. */
export const ATTENDANCE_KPI_KEYS = ['present', 'late', 'onLeave', 'absent', 'pendingApprovals', 'avgHours'] as const;
export type AttendanceKpiKey = (typeof ATTENDANCE_KPI_KEYS)[number];

/** Chart keys of the Night Blue attendance dashboard, in slot order 1-6. */
export const ATTENDANCE_CHART_KEYS = ['byDay', 'todayByStatus', 'presentVsExpected', 'hoursVsLate', 'lateTrend', 'pendingByDepartment'] as const;
export type AttendanceChartKey = (typeof ATTENDANCE_CHART_KEYS)[number];

/**
 * The words on the Night Blue dashboard. The counting is the same as above:
 * on the Today period the four people numbers count people on that day; on a
 * week, month or year they count person-days. "Absent" on a longer period is
 * the settled "Absent days" rule (past days only), exactly as on the old
 * month and year pages.
 */
export const DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'present', label: 'Present', info: 'Punched in, out of expected.', rule: 'Today: people with a punch-in out of people expected. Longer periods: days in out of expected days. Expected includes past working days with no stored record for someone attendance applied to (they are not counted as absent). Days off worked (a holiday or weekly off with a punch-in or started work) add to the count, as in the monthly report, but not to expected or the percentage. The percentage is sent by the server.' },
  { id: 'late', label: 'Late', info: 'Punched in after start time plus grace.', rule: 'Days with a punch-in whose late minutes are above zero, excused or not. The share of present is sent by the server.' },
  { id: 'onLeave', label: 'On Leave', info: 'Approved leave, paid or unpaid. A half day counts as half.', rule: 'Approved leave covering the day; a half-day leave counts as half. Leave waiting for approval is not counted.' },
  { id: 'absent', label: 'Absent', info: 'Expected, no punch and no approved leave.', rule: 'Today: recorded with no punch and no leave. Longer periods: settled past working days recorded as absent or unreported-absence unpaid.' },
  { id: 'pendingApprovals', label: 'Pending Approvals', info: 'Fix requests waiting, plus missing punch-outs to check.', rule: 'Fix requests still waiting for a decision, plus days this month with a missing punch-out still to check.' },
  { id: 'avgHours', label: 'Avg Hours Worked', info: 'Average worked time per closed day.', rule: 'Today: average worked time yesterday per person who came in and punched out. Longer periods: average worked time per closed day.' },
];

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval. The thresholds are a first
 * proposal; changing a number here changes the flag everywhere.
 */
export const ATTENDANCE_FLAG_RULES = {
  /** Present is flagged when it is under this share of expected. */
  presentBelowShare: 0.8,
  /** Late is flagged when it is over this share of present. */
  lateAboveShare: 0.1,
  /** Absent is flagged when it is over this share of expected. */
  absentAboveShare: 0.05,
  /** Pending Approvals is flagged when more than this many wait. */
  pendingAbove: 10,
  /** "Present vs Expected by Department" is flagged when any department is under this share of expected. */
  departmentPresentBelowShare: 0.8,
  /** "Pending Approvals by Department" is flagged when any department has more than this many waiting. */
  departmentPendingAbove: 5,
} as const;

export interface FlagInput {
  present: { value: number | null; of: number | null };
  late: number | null;
  absent: number | null;
  pendingApprovals: number | null;
  departments: Array<{ present: number; expected: number }>;
  pendingByDepartment: Array<{ fixRequests: number; forgotPunchOut: number }>;
}

/** Applies ATTENDANCE_FLAG_RULES. A number that is not known is never flagged. */
export function attendanceFlags(input: FlagInput): Record<AttendanceKpiKey | AttendanceChartKey, boolean> {
  const r = ATTENDANCE_FLAG_RULES;
  const { value: present, of: expected } = input.present;
  const known = (n: number | null): n is number => n != null;
  return {
    present: known(present) && known(expected) && expected > 0 && present < expected * r.presentBelowShare,
    late: known(input.late) && known(present) && present > 0 && input.late > present * r.lateAboveShare,
    onLeave: false,
    absent: known(input.absent) && known(expected) && expected > 0 && input.absent > expected * r.absentAboveShare,
    pendingApprovals: known(input.pendingApprovals) && input.pendingApprovals > r.pendingAbove,
    avgHours: false,
    byDay: false,
    todayByStatus: false,
    presentVsExpected: input.departments.some((d) => d.expected > 0 && d.present < d.expected * r.departmentPresentBelowShare),
    hoursVsLate: false,
    lateTrend: false,
    pendingByDepartment: input.pendingByDepartment.some((d) => d.fixRequests + d.forgotPunchOut > r.departmentPendingAbove),
  };
}
