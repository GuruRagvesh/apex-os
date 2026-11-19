// Dashboard 09 (Company today): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/company/company.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { Tone } from '../tokens';
import type { AgeBucket } from './company-types';

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'inToday' | 'onLeaveToday' | 'ticketsOverdue' | 'projectsBehind' | 'joinedLeft' | 'waitingForDecision';

export const COMPANY_WORDS: Record<Key, NumberWords> = {
  inToday: { label: 'people are in today', sentence: 'From Attendance', rule: 'People who came in today, out of people expected today. The same number as the Attendance overview.' },
  onLeaveToday: { label: 'are on leave today', sentence: 'From Leave', rule: 'People whose approved leave covers today; a half-day leave counts as half. The same number as the Leave overview.' },
  ticketsOverdue: { label: 'tickets are overdue', sentence: 'From Tickets', rule: 'Open tickets past their due time right now; blocked tickets are paused and not counted. The same number as the Tickets overview.' },
  projectsBehind: { label: 'projects are behind', sentence: 'From Projects', rule: 'Running projects with at least one overdue ticket, or whose planned end day has passed. The same number as the Projects overview.' },
  joinedLeft: { label: 'joined and left this month', sentence: 'From People', rule: 'People whose work started between the 1st of this month and today, and people whose last working day was this month, before today. The same numbers as the People overview.' },
  waitingForDecision: { label: 'things wait for a decision', sentence: 'Leave, fixes, transfers, exits', rule: 'Requests still waiting for a decision. The same number as Data health.' },
};

/** Shown in a card or tile whose source could not be read this time. */
export const SOURCE_FAILED = 'This part could not be worked out just now.';

export const BUCKETS: Array<{ key: AgeBucket; label: string; tone: Tone }> = [
  { key: 'today', label: 'Today', tone: 'info' },
  { key: 'oneToThree', label: '1 to 3 days', tone: 'accent' },
  { key: 'fourToSeven', label: '4 to 7 days', tone: 'warning' },
  { key: 'overAWeek', label: 'More than a week', tone: 'danger' },
];
