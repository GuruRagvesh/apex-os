// Dashboard 04 (Tickets): the label and the one-line explanation ("i") for each
// number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/tickets/tickets.definitions.ts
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

type Key = 'open' | 'dueToday' | 'overdue' | 'finishedThisWeek' | 'waitingForReview' | 'sentBackThisWeek';

export const TICKET_WORDS: Record<Key, NumberWords> = {
  open: { label: 'Open', info: 'Tickets not started, in progress or waiting for review.' },
  dueToday: { label: 'Due today', info: 'Open tickets, not blocked and not yet late, due later today.' },
  overdue: { label: 'Overdue', info: 'Open tickets past their due time. Blocked tickets are not counted.' },
  finishedThisWeek: { label: 'Completed', info: 'Tickets marked done this week, Monday to Sunday.' },
  waitingForReview: { label: 'In review', info: 'Open tickets handed in and waiting for someone to check them.' },
  sentBackThisWeek: { label: 'Sent back', info: 'Times a reviewer sent work back this week, Monday to Sunday.' },
};

export const TICKET_CARDS = {
  flow: { title: 'New vs completed', info: 'New and completed tickets per day, last 14 days.' },
  steps: { title: 'Open by status', info: 'Open tickets by where they are now.' },
  overdue: { title: 'Overdue', info: 'Open tickets past their due time, most overdue first.' },
  departments: { title: 'Workload by department', info: 'Open tickets owned by each department, for the people in it.' },
  plan: { title: 'Planned vs actual hours', info: 'Planned and actual hours by kind of work, tickets completed in the last 8 weeks.' },
  sentBack: { title: 'Sent back', info: 'Times work was sent back per week, last 8 weeks.' },
} satisfies Record<string, CardWords>;

export const STEP_LABELS = {
  notStarted: 'Not started',
  inProgress: 'In progress',
  waitingForReview: 'Waiting for review',
  sentBack: 'Sent back',
  blocked: 'Blocked',
} as const;

export const NOW_ONLY = 'This shows the work as it is right now, so it is shown for today only.';
