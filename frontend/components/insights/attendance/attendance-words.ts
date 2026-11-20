// Dashboard 01 (Attendance): the label and the one-line explanation ("i")
// for each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/attendance/attendance.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  /** One to three words under the number. */
  label: string;
  /** One line, under 90 characters, shown by the "i". */
  info: string;
}

export interface CardWords {
  /** A short label, not a question. */
  title: string;
  /** One line, under 90 characters, shown by the "i". */
  info: string;
}

type Words<K extends string> = Record<K, NumberWords>;

export const TODAY_WORDS: Words<'in' | 'late' | 'leave' | 'notIn' | 'needOk' | 'workedYesterday'> = {
  in: { label: 'Present', info: 'Anyone who has punched in today.' },
  late: { label: 'Late', info: 'Punched in after start time plus grace.' },
  leave: { label: 'Leave', info: 'On approved leave, paid or unpaid.' },
  notIn: { label: 'Absent', info: 'Expected today, not punched in and not on leave.' },
  needOk: { label: 'Pending approvals', info: 'Requests received and not yet decided.' },
  workedYesterday: { label: 'Avg. hours', info: 'Average hours worked yesterday per person present.' },
};

export const MONTH_WORDS: Words<'workingDaysDone' | 'usualDay' | 'late' | 'leave' | 'missed' | 'toCheck'> = {
  workingDaysDone: { label: 'Working days', info: 'Working days so far, out of working days in the month.' },
  usualDay: { label: 'Avg. present', info: 'People present on an average past working day, out of people expected.' },
  late: { label: 'Late arrivals', info: 'Times someone punched in after start time plus grace.' },
  leave: { label: 'Leave days', info: 'Approved leave days, paid and unpaid. A half day counts as half.' },
  missed: { label: 'Absent days', info: 'Checked working days with no punch and no approved leave.' },
  toCheck: { label: 'Days to review', info: 'Days the system could not decide. Must be zero before the month closes.' },
};

export const YEAR_WORDS: Words<'monthsClosed' | 'usualDay' | 'late' | 'paidLeave' | 'unpaidLeave' | 'missed'> = {
  monthsClosed: { label: 'Months closed', info: 'Months of this year that HR has closed.' },
  usualDay: { label: 'Avg. present', info: 'People present on an average past working day, out of people expected.' },
  late: { label: 'Late arrivals', info: 'Times someone punched in after start time plus grace this year.' },
  paidLeave: { label: 'Leave days', info: 'Approved paid leave days this year. A half day counts as half.' },
  unpaidLeave: { label: 'Unpaid leave days', info: 'Approved unpaid leave days this year. A half day counts as half.' },
  missed: { label: 'Absent days', info: 'Checked working days this year with no punch and no approved leave.' },
};

export const MY_WORDS: Words<'cameIn' | 'workedToday' | 'daysIn' | 'late' | 'leaveLeft' | 'toFix'> = {
  cameIn: { label: 'Punch in', info: 'Your first punch-in today.' },
  workedToday: { label: 'Worked today', info: 'Time worked today, minus breaks.' },
  daysIn: { label: 'Days present', info: 'Days you punched in, out of working days so far this month.' },
  late: { label: 'Late', info: 'Days this month you punched in after start time plus grace.' },
  leaveLeft: { label: 'Leave balance', info: 'Paid leave days left this year, after approved and pending leave.' },
  toFix: { label: 'Days to fix', info: 'Your days this month with a missing punch, waiting for review.' },
};

export const TODAY_CARDS = {
  rightNow: { title: 'Right now', info: 'Everyone expected today, split by where they are now.' },
  arrivals: { title: 'Arrival times', info: 'People who punched in, per half hour. The line marks start time.' },
  departments: { title: 'By department', info: 'People present, out of people expected, per department.' },
  week: { title: 'This week', info: 'People present, on leave and absent each day, Monday to Sunday.' },
  people: { title: 'People', info: 'Everyone expected today, A to Z. A name opens the Attendance Console.' },
  pending: { title: 'Pending approvals', info: 'Items waiting for a decision. A line opens the Attendance Console.' },
} satisfies Record<string, CardWords>;

export const MONTH_CARDS = {
  byDay: { title: 'Day by day', info: 'People present, on leave and absent on each day of the month.' },
  late: { title: 'Late arrivals', info: 'Late arrivals per week, this month and last month.' },
  leaveTypes: { title: 'Leave by type', info: 'Approved leave days this month, by type.' },
  departments: { title: 'By department', info: 'Days present, late, on leave and absent per department.' },
  people: { title: 'By person', info: 'Days per employee this month, A to Z. Not a ranking.' },
  close: { title: 'Month close', info: 'Everything here must be zero before HR can close the month.' },
} satisfies Record<string, CardWords>;

export const YEAR_CARDS = {
  byMonth: { title: 'Month by month', info: 'Days present, on leave and absent each month. Future months stay empty.' },
  late: { title: 'Late arrivals vs last year', info: 'Late arrivals per month, this year and last year.' },
  leave: { title: 'Leave by month', info: 'Paid and unpaid leave days per month.' },
  heatmap: { title: 'Absent days by department', info: 'Absent days per department and month. Darker means more days.' },
  departments: { title: 'By department', info: 'Totals for the year, per department.' },
  months: { title: 'Month status', info: 'Closed months never change. Open months can.' },
} satisfies Record<string, CardWords>;

export const MY_CARDS = {
  today: { title: 'Today', info: 'Time worked today against your shift.' },
  month: { title: 'This month', info: 'Each day of the month, Monday first.' },
  week: { title: 'Hours this week', info: 'Hours worked each day this week. The dashed line is your shift.' },
  leave: { title: 'Leave balance', info: 'Leave days left this year, by type.' },
  requests: { title: 'My requests', info: 'Your correction and leave requests.' },
} satisfies Record<string, CardWords>;
