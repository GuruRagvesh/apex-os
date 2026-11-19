// Dashboard 01 (Attendance): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/attendance/attendance.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
// One rule is reworded for the screen: "months closed" says "closed" where the
// backend text names the close status.

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Words<K extends string> = Record<K, NumberWords>;

export const TODAY_WORDS: Words<'in' | 'late' | 'leave' | 'notIn' | 'needOk' | 'workedYesterday'> = {
  in: { label: 'people are in', sentence: 'Anyone who has punched in today', rule: 'People with a punch-in today, out of people expected today (working day, attendance applies).' },
  late: { label: 'came late', sentence: 'Punched in after their start time plus grace', rule: 'People in today whose late minutes are above zero, excused or not.' },
  leave: { label: 'are on leave', sentence: 'Approved leave, paid or unpaid', rule: 'Approved leave covering today; a half-day leave counts as half. Leave waiting for approval is not counted.' },
  notIn: { label: 'not in, no word', sentence: 'Expected today, no punch and no leave', rule: 'People expected today recorded with no punch and no leave.' },
  needOk: { label: 'need your OK', sentence: 'Fix requests and missing punch-outs', rule: 'Fix requests still waiting for a decision, plus days this month with a missing punch-out still to check.' },
  workedYesterday: { label: 'worked yesterday', sentence: 'Average per person who came in', rule: 'Average worked time yesterday (punch-in to punch-out, minus breaks), counting only people who came in and punched out.' },
};

export const MONTH_WORDS: Words<'workingDaysDone' | 'usualDay' | 'late' | 'leave' | 'missed' | 'toCheck'> = {
  workingDaysDone: { label: 'working days done', sentence: 'The month so far', rule: 'Company working days up to today, out of company working days in the month (company calendar).' },
  usualDay: { label: 'people in on a usual day', sentence: 'Average across working days', rule: 'Average people in per past working day, out of average people expected per past working day. Today is not included.' },
  late: { label: 'late arrivals', sentence: 'Times someone came in late', rule: 'Days with a punch-in whose late minutes are above zero.' },
  leave: { label: 'leave days taken', sentence: 'Paid and unpaid together', rule: 'Approved leave days; a half-day leave counts as half.' },
  missed: { label: 'days missed, no leave', sentence: 'Counted only after the day is checked', rule: 'Settled working days before today recorded as absent, or unpaid because of an unreported absence. Days with no result are not counted here.' },
  toCheck: { label: 'days still to check', sentence: 'Must be zero before the month closes', rule: 'Days waiting for review, plus past working days with no result for someone attendance applies to.' },
};

export const YEAR_WORDS: Words<'monthsClosed' | 'usualDay' | 'late' | 'paidLeave' | 'unpaidLeave' | 'missed'> = {
  monthsClosed: { label: 'months closed', sentence: 'Months HR has closed', rule: 'Months of the year that HR has closed.' },
  usualDay: { label: 'people in on a usual day', sentence: 'Average across working days', rule: 'Average people in per past working day, out of average people expected per past working day.' },
  late: { label: 'late arrivals', sentence: 'Compared with the same part of last year', rule: 'Days with a punch-in whose late minutes are above zero. The comparison uses last year from its start to the same date.' },
  paidLeave: { label: 'leave days taken', sentence: 'Paid leave', rule: 'Approved paid leave days; a half day counts as half.' },
  unpaidLeave: { label: 'unpaid leave days', sentence: 'Leave without pay', rule: 'Approved unpaid leave days; a half day counts as half.' },
  missed: { label: 'days missed, no leave', sentence: 'After checking', rule: 'Settled working days before today recorded as absent, or unpaid because of an unreported absence. Days with no result are not counted here.' },
};

export const MY_WORDS: Words<'cameIn' | 'workedToday' | 'daysIn' | 'late' | 'leaveLeft' | 'toFix'> = {
  cameIn: { label: 'came in at', sentence: 'Today', rule: 'Your first punch-in today, as last recorded.' },
  workedToday: { label: 'worked today', sentence: 'Breaks not counted', rule: "Worked time on today's record, minus breaks, out of your shift's minimum working time." },
  daysIn: { label: 'working days in', sentence: 'This month', rule: 'Days you punched in, out of working days you were expected so far this month.' },
  late: { label: 'times late', sentence: 'This month', rule: 'Days this month whose late minutes are above zero.' },
  leaveLeft: { label: 'leave left', sentence: 'This year', rule: "Paid leave allocation for this year, minus approved and pending leave (the Leave page's balance)." },
  toFix: { label: 'days to fix', sentence: 'A punch is missing', rule: 'Your days this month waiting for review.' },
};
