// Dashboard 02 (Leave): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/leave/leave.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'onLeaveToday' | 'needAnswer' | 'leaveDaysThisMonth' | 'unpaidDaysThisMonth' | 'offNextWeek' | 'owesProof';

export const LEAVE_WORDS: Record<Key, NumberWords> = {
  onLeaveToday: { label: 'are on leave today', sentence: 'Approved leave, paid or unpaid', rule: 'People whose approved leave covers today. A half-day leave counts as half. Leave still waiting for approval is not counted.' },
  needAnswer: { label: 'requests need an answer', sentence: 'Oldest has waited — days', rule: 'Leave requests still waiting for a decision, for people you can see. The wait is counted from the day the request was sent.' },
  leaveDaysThisMonth: { label: 'leave days this month', sentence: 'Paid leave', rule: 'Paid leave days on past days of this month, from the day records. A half day counts as half.' },
  unpaidDaysThisMonth: { label: 'unpaid days this month', sentence: 'Leave without pay', rule: 'Unpaid leave days on past days of this month, from the day records. A half day counts as half.' },
  offNextWeek: { label: 'people off next week', sentence: 'Already approved', rule: 'People with approved leave on any day of next week, Monday to Sunday.' },
  owesProof: { label: 'still owe proof', sentence: 'Emergency leave waiting for a document', rule: 'Emergency leave requests that have a date for the document and no document yet. Rejected and cancelled requests are not counted.' },
};

export const KIND_LABELS = {
  planned: 'Planned leave',
  emergency: 'Emergency leave',
  halfDays: 'Half days',
  compOff: 'Comp off used',
  unpaid: 'Unpaid leave',
} as const;
