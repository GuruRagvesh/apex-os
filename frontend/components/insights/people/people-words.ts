// Dashboard 06 (People): the label and the one-line explanation ("i") for
// each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/people/people.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { FinalPayState, StepState } from './people-types';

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

type Key = 'worksHere' | 'joinedThisMonth' | 'leftThisMonth' | 'servingNotice' | 'onProbation' | 'exitsNotFinished';

export const PEOPLE_WORDS: Record<Key, NumberWords> = {
  worksHere: { label: 'Headcount', info: 'People employed on this day. System accounts are never counted.' },
  joinedThisMonth: { label: 'Joined', info: 'People who started work this month, up to this day.' },
  leftThisMonth: { label: 'Left', info: 'People whose last working day was this month, before this day.' },
  servingNotice: { label: 'On notice', info: 'Resigned, last working day is today or later.' },
  onProbation: { label: 'On probation', info: 'People working today whose record says they are on probation.' },
  exitsNotFinished: { label: 'Exits in progress', info: 'Last working day has passed; clearance or final pay still open.' },
};

export const PEOPLE_CARDS = {
  trend: { title: 'Headcount trend', info: 'People at the end of each month, and who joined and left that month.' },
  departments: { title: 'By department', info: 'People working today in each department.' },
  coming: { title: 'Joining and leaving', info: 'Who joins, leaves or moves department in the next 30 days.' },
  probation: { title: 'Probation ending', info: 'Probation that ends in the next 30 days.' },
  exits: { title: 'Exits in progress', info: 'People who have resigned and whose exit is still open.' },
  staffKinds: { title: 'By employment type', info: 'People working today, by employment type.' },
} satisfies Record<string, CardWords>;

export const STEP_WORDS: Record<StepState, string> = { DONE: 'Done', OPEN: 'Open', NONE: 'Not set up' };
export const FINAL_PAY_WORDS: Record<FinalPayState, string> = {
  NOT_STARTED: 'Not started',
  ON_HOLD: 'On hold',
  READY: 'Ready to release',
  RELEASED: 'Released',
  CANCELLED: 'Cancelled',
  NONE: 'Not set up',
};

export const COMING_WORDS = { JOINING: 'Joining', LEAVING: 'Last day', MOVING: 'Moving department' } as const;

export const NOW_ONLY = 'This shows things as they are right now, so it is shown for today only.';
