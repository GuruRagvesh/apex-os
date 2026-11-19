// Dashboard 04 (Tickets): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/tickets/tickets.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'open' | 'dueToday' | 'overdue' | 'finishedThisWeek' | 'waitingForReview' | 'sentBackThisWeek';

export const TICKET_WORDS: Record<Key, NumberWords> = {
  open: { label: 'tickets are open', sentence: 'Not finished yet', rule: 'Tickets not started, in progress or waiting for review. Tickets still waiting for approval to be created are not counted.' },
  dueToday: { label: 'are due today', sentence: 'Must finish today', rule: 'Open tickets, not blocked and not yet late, whose due time is later today. Reviews due today count too.' },
  overdue: { label: 'are overdue', sentence: 'Past their due time', rule: 'Open tickets past their due time, by the same timing rule the ticket list uses. Blocked tickets are paused and not counted.' },
  finishedThisWeek: { label: 'finished this week', sentence: 'Monday to today', rule: 'Tickets marked done this week, Monday to Sunday. A ticket closed without being done first was cancelled and is not counted.' },
  waitingForReview: { label: 'waiting for review', sentence: 'Done, not yet checked', rule: 'Open tickets handed in and waiting for someone to check them.' },
  sentBackThisWeek: { label: 'sent back this week', sentence: 'Needed to be done again', rule: 'Times a reviewer sent work back to be done again this week. A ticket sent back twice counts twice. Work taken back by its own owner is not counted.' },
};

export const STEP_LABELS = {
  notStarted: 'Not started',
  inProgress: 'In progress',
  waitingForReview: 'Waiting for review',
  sentBack: 'Sent back',
  blocked: 'Blocked',
} as const;

export const NOW_ONLY = 'This shows the work as it is right now, so it is shown for today only.';
