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

/** Statuses a punched-in day can carry. A punch-in on any of these counts as "In". */
export const IN_STATUSES = ['PRESENT', 'LATE', 'LATE_EXEMPTED', 'HALF_DAY', 'MISSING_PUNCH'] as const;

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
export const APPROVED_FIX_REQUEST_STATUSES = ['APPROVED', 'HR_APPROVED'] as const;
export const REJECTED_FIX_REQUEST_STATUSES = ['REJECTED'] as const;

/** Month-close statuses that mean "HR has closed the month" (FINALIZED or SENT). */
export const CLOSED_MONTH_STATUSES = ['FINALIZED', 'SENT'] as const;

export interface WordRule {
  word: string;
  means: string;
  counts: string;
  doesNotCount: string;
}

/** The words-and-rules table, as shown on the canvas. */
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

export const TODAY_NUMBERS: NumberDefinition[] = [
  { id: 'in', label: 'Present', info: 'Anyone who has punched in today.', rule: 'People with a punch-in today, out of people expected today (working day, attendance applies).' },
  { id: 'late', label: 'Late', info: 'Punched in after start time plus grace.', rule: 'People in today whose late minutes are above zero, excused or not.' },
  { id: 'leave', label: 'Leave', info: 'On approved leave, paid or unpaid.', rule: 'Approved leave covering today; a half-day leave counts as half. Leave waiting for approval is not counted.' },
  { id: 'notIn', label: 'Absent', info: 'Expected today, not punched in and not on leave.', rule: 'People expected today recorded with no punch and no leave.' },
  { id: 'needOk', label: 'Pending approvals', info: 'Requests received and not yet decided.', rule: 'Fix requests still waiting for a decision, plus days this month with a missing punch-out still to check.' },
  { id: 'workedYesterday', label: 'Avg. hours', info: 'Average hours worked yesterday per person present.', rule: 'Average worked time yesterday (punch-in to punch-out, minus breaks), counting only people who came in and punched out.' },
];

export const MONTH_NUMBERS: NumberDefinition[] = [
  { id: 'workingDaysDone', label: 'Working days', info: 'Working days so far, out of working days in the month.', rule: 'Company working days up to today, out of company working days in the month (company calendar).' },
  { id: 'usualDay', label: 'Avg. present', info: 'People present on an average past working day, out of people expected.', rule: 'Average people in per past working day, out of average people expected per past working day. Today is not included.' },
  { id: 'late', label: 'Late arrivals', info: 'Times someone punched in after start time plus grace.', rule: 'Days with a punch-in whose late minutes are above zero.' },
  { id: 'leave', label: 'Leave days', info: 'Approved leave days, paid and unpaid. A half day counts as half.', rule: 'Approved leave days; a half-day leave counts as half.' },
  { id: 'missed', label: 'Absent days', info: 'Checked working days with no punch and no approved leave.', rule: 'Settled working days before today recorded as absent, or unpaid because of an unreported absence. Days with no result are not counted here.' },
  { id: 'toCheck', label: 'Days to review', info: 'Days the system could not decide. Must be zero before the month closes.', rule: 'Days waiting for review, plus past working days with no result for someone attendance applies to.' },
];

export const YEAR_NUMBERS: NumberDefinition[] = [
  { id: 'monthsClosed', label: 'Months closed', info: 'Months of this year that HR has closed.', rule: 'Months of the year that HR has closed, including months already sent to finance.' },
  { id: 'usualDay', label: 'Avg. present', info: 'People present on an average past working day, out of people expected.', rule: 'Average people in per past working day, out of average people expected per past working day.' },
  { id: 'late', label: 'Late arrivals', info: 'Times someone punched in after start time plus grace this year.', rule: 'Days with a punch-in whose late minutes are above zero. The comparison uses last year from its start to the same date.' },
  { id: 'paidLeave', label: 'Leave days', info: 'Approved paid leave days this year. A half day counts as half.', rule: 'Approved paid leave days; a half day counts as half.' },
  { id: 'unpaidLeave', label: 'Unpaid leave days', info: 'Approved unpaid leave days this year. A half day counts as half.', rule: 'Approved unpaid leave days; a half day counts as half.' },
  { id: 'missed', label: 'Absent days', info: 'Checked working days this year with no punch and no approved leave.', rule: 'Settled working days before today recorded as absent, or unpaid because of an unreported absence. Days with no result are not counted here.' },
];

export const MY_NUMBERS: NumberDefinition[] = [
  { id: 'cameIn', label: 'Punch in', info: 'Your first punch-in today.', rule: 'Your first punch-in today, as last recorded.' },
  { id: 'workedToday', label: 'Worked today', info: 'Time worked today, minus breaks.', rule: 'Worked time on today\'s record, minus breaks, out of your shift\'s minimum working time.' },
  { id: 'daysIn', label: 'Days present', info: 'Days you punched in, out of working days so far this month.', rule: 'Days you punched in, out of working days you were expected so far this month.' },
  { id: 'late', label: 'Late', info: 'Days this month you punched in after start time plus grace.', rule: 'Days this month whose late minutes are above zero.' },
  { id: 'leaveLeft', label: 'Leave balance', info: 'Paid leave days left this year, after approved and pending leave.', rule: 'Paid leave allocation for this financial year, minus approved and pending leave (the Leave page\'s balance).' },
  { id: 'toFix', label: 'Days to fix', info: 'Your days this month with a missing punch, waiting for review.', rule: 'Your days this month waiting for review.' },
];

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
  { id: 'present', label: 'Present', info: 'Punched in, out of expected.', rule: 'Today: people with a punch-in out of people expected. Longer periods: days in out of expected days.' },
  { id: 'late', label: 'Late', info: 'Punched in after start time plus grace.', rule: 'Days with a punch-in whose late minutes are above zero, excused or not.' },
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

export const ATTENDANCE_FLAG_TEXT: Partial<Record<AttendanceKpiKey | AttendanceChartKey, string>> = {
  present: 'Present is under 80% of expected.',
  late: 'More than 10% of people present came late.',
  absent: 'Absent is over 5% of expected.',
  pendingApprovals: 'More than 10 approvals are waiting.',
  presentVsExpected: 'A department is present under 80% of expected.',
  pendingByDepartment: 'A department has more than 5 approvals waiting.',
};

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

export const ATTENDANCE_DEFINITIONS = {
  words: ATTENDANCE_WORDS,
  today: TODAY_NUMBERS,
  month: MONTH_NUMBERS,
  year: YEAR_NUMBERS,
  me: MY_NUMBERS,
  dashboard: DASHBOARD_NUMBERS,
  flagRules: ATTENDANCE_FLAG_RULES,
  status: 'PROPOSED' as const,
};
