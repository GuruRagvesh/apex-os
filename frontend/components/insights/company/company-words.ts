// Dashboard 09 (Company today): the label and the one-line explanation ("i")
// for each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/company/company.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { Tone } from '../tokens';
import type { AgeBucket } from './company-types';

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

type Key = 'inToday' | 'onLeaveToday' | 'ticketsOverdue' | 'projectsBehind' | 'joinedLeft' | 'waitingForDecision';

export const COMPANY_WORDS: Record<Key, NumberWords> = {
  inToday: { label: 'Present', info: 'Punched in today, out of those expected. Same as the Attendance page.' },
  onLeaveToday: { label: 'On leave', info: 'Approved leave covering today. A half day counts as half. Same as Leave.' },
  ticketsOverdue: { label: 'Overdue tickets', info: 'Open tickets past their due time. Blocked tickets are not counted.' },
  projectsBehind: { label: 'Delayed projects', info: 'Running projects with an overdue ticket, or past their planned end day.' },
  joinedLeft: { label: 'Joined / left', info: 'Joined this month (+), and left this month before today (−).' },
  waitingForDecision: { label: 'Pending approvals', info: 'Requests still waiting for a decision. Same as Data health.' },
};

export const COMPANY_CARDS = {
  today: { title: 'Attendance today', info: 'Everyone expected today, split by where they are now.' },
  departments: { title: 'By department', info: 'One row per department, A to Z.' },
  waiting: { title: 'Pending approvals', info: 'Open requests, alerts and setup problems, by age. From Data health.' },
  tickets: { title: 'Tickets: new vs completed', info: 'New and completed tickets per week, Monday to Sunday.' },
  projects: { title: 'Projects', info: 'Running projects, on track or delayed. From Projects.' },
  trust: { title: 'Data health', info: 'Missing employee details and attendance days to check. From Data health.' },
} satisfies Record<string, CardWords>;

/** Shown in a card or tile whose source could not be read this time. */
export const SOURCE_FAILED = 'This part could not be worked out just now.';

/** Shown under the tiles, naming tiles whose source could not be read this time. */
export const SOURCE_FAILED_TILES = 'Could not be worked out just now';

/** Ages are not a status, so every bar is neutral. */
export const BUCKETS: Array<{ key: AgeBucket; label: string; tone: Tone }> = [
  { key: 'today', label: 'Today', tone: 'neutral' },
  { key: 'oneToThree', label: '1 to 3 days', tone: 'neutral' },
  { key: 'fourToSeven', label: '4 to 7 days', tone: 'neutral' },
  { key: 'overAWeek', label: 'More than a week', tone: 'neutral' },
];
