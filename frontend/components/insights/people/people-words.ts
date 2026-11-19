// Dashboard 06 (People): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/people/people.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { FinalPayState, StepState } from './people-types';

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'worksHere' | 'joinedThisMonth' | 'leftThisMonth' | 'servingNotice' | 'onProbation' | 'exitsNotFinished';

export const PEOPLE_WORDS: Record<Key, NumberWords> = {
  worksHere: { label: 'people work here today', sentence: 'Employed today', rule: 'People whose employment record covers today. People with no record are counted from their joining and last working dates; people with neither are left out. People whose sign-in is switched off and who have no end date are left out too. System accounts are never counted.' },
  joinedThisMonth: { label: 'joined this month', sentence: 'Started work', rule: 'People whose employment started between the 1st of this month and today. Someone who came back the day after leaving is not counted again.' },
  leftThisMonth: { label: 'left this month', sentence: 'Last working day passed', rule: 'People whose last working day was this month, before today.' },
  servingNotice: { label: 'are serving notice', sentence: 'Resigned, still working', rule: 'Open resignations whose last working day is today or later.' },
  onProbation: { label: 'are on probation', sentence: 'Not yet confirmed', rule: 'People working today whose employment record says they are on probation. People with no probation status recorded are not counted.' },
  exitsNotFinished: { label: 'exits not finished', sentence: 'Clearance or final pay still open', rule: 'Open resignations whose last working day has passed and whose clearance or final pay is still open.' },
};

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
