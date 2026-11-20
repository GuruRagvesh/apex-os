// Dashboard 02 (Leave): the label and the one-line explanation ("i") for each
// number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/leave/leave.definitions.ts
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

type Key = 'onLeaveToday' | 'needAnswer' | 'leaveDaysThisMonth' | 'unpaidDaysThisMonth' | 'offNextWeek' | 'owesProof';

export const LEAVE_WORDS: Record<Key, NumberWords> = {
  onLeaveToday: { label: 'On leave', info: 'People on approved leave today, paid or unpaid. A half day counts as half.' },
  needAnswer: { label: 'Pending requests', info: 'Leave requests waiting for a decision, for people you can see.' },
  leaveDaysThisMonth: { label: 'Leave days', info: 'Paid leave days so far this month. A half day counts as half.' },
  unpaidDaysThisMonth: { label: 'Unpaid days', info: 'Unpaid leave days so far this month. A half day counts as half.' },
  offNextWeek: { label: 'Off next week', info: 'People with approved leave on any day next week, Monday to Sunday.' },
  owesProof: { label: 'Proof pending', info: 'Emergency leave with a document due and no document yet.' },
};

export const LEAVE_CARDS = {
  week: { title: 'On leave this week', info: 'Approved leave each day this week, Monday to Sunday.' },
  pending: { title: 'Pending requests', info: 'Requests waiting for a decision, with the oldest wait. A line opens Leave.' },
  byMonth: { title: 'Leave by month', info: 'Paid and unpaid leave days per month this year.' },
  byType: { title: 'Leave by type', info: 'Approved leave days this year, by type.' },
  balance: { title: 'Leave balance', info: 'Leave left, taken and unpaid this year per employee, A to Z.' },
  nextWeek: { title: 'Next week by department', info: 'People off next week, out of people in each department.' },
} satisfies Record<string, CardWords>;

export const KIND_LABELS = {
  planned: 'Planned leave',
  emergency: 'Emergency leave',
  halfDays: 'Half days',
  compOff: 'Comp off used',
  unpaid: 'Unpaid leave',
} as const;
