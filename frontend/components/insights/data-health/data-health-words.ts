// Dashboard 10 (Data health): the label and the one-line explanation ("i") for
// each number, the title and explanation for each card, and the words for each
// state. Number words are copied from
// backend/src/modules/platform/insights/data-health/data-health.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { Tone } from '../tokens';
import type { AgeBucket, Fixer, MissingKey, UploadState } from './data-health-types';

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

type Key = 'peopleMissing' | 'daysToCheck' | 'requestsWaiting' | 'uploadErrors' | 'monthsOpen' | 'setupProblems';

export const DATA_HEALTH_WORDS: Record<Key, NumberWords> = {
  peopleMissing: { label: 'Incomplete profiles', info: 'Active employees missing a joining date, department, manager, shift or setup.' },
  daysToCheck: { label: 'Days to review', info: 'Attendance days this year the system could not decide.' },
  requestsWaiting: { label: 'Pending approvals', info: 'Leave, fix, move and exit requests waiting for a decision.' },
  uploadErrors: { label: 'Failed uploads', info: 'Attendance uploads in the last 90 days with rows that had errors.' },
  monthsOpen: { label: 'Open months', info: 'Ended months this year that HR has not closed, out of ended months.' },
  setupProblems: { label: 'Setup issues', info: 'Open people and policy setup problems.' },
};

export const DATA_HEALTH_CARDS = {
  fixFirst: { title: 'Open issues', info: 'Problems with the most items first, who fixes them and what they affect.' },
  waiting: { title: 'Pending by age', info: 'Open requests, alerts and setup problems, by how long they have waited.' },
  people: { title: 'Incomplete profiles', info: 'Employees missing a profile detail, or with sign-in off and no end date.' },
  trend: { title: 'Open issues trend', info: 'Open problems at the end of each week.' },
  months: { title: 'Month status', info: 'Months of this year. Closed months never change.' },
  uploads: { title: 'Recent uploads', info: 'Attendance and asset files, newest first.' },
} satisfies Record<string, CardWords>;

export const FIXER_LABEL: Record<Fixer, string> = { HR: 'HR', ADMIN: 'Admin', MANAGER: 'Manager' };

export const BUCKETS: Array<{ key: AgeBucket; label: string; tone: Tone }> = [
  { key: 'today', label: 'Today', tone: 'neutral' },
  { key: 'oneToThree', label: '1 to 3 days', tone: 'neutral' },
  { key: 'fourToSeven', label: '4 to 7 days', tone: 'warning' },
  { key: 'overAWeek', label: 'More than a week', tone: 'danger' },
];

export const MISSING_LABEL: Record<MissingKey, string> = {
  JOINING_DATE: 'Joining date',
  DEPARTMENT: 'Department',
  REPORTING_LINE: 'Manager',
  MANAGER_NOT_FOUND: 'Manager not found',
  SHIFT: 'Shift',
  ATTENDANCE_SETUP: 'Attendance setup',
  SIGN_IN_OFF_NO_END: 'Sign-in off, no end date',
};

export const UPLOAD_STATE: Record<UploadState, { label: string; tone: Tone }> = {
  WORKED: { label: 'Completed', tone: 'success' },
  ERRORS: { label: 'Failed', tone: 'danger' },
  WAITING: { label: 'Pending approval', tone: 'info' },
  IN_PROGRESS: { label: 'In progress', tone: 'neutral' },
  CHECK_AGAIN: { label: 'Needs review', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
