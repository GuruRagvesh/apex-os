// Dashboard 10 (Data health): the label, sentence and rule for each number, and
// the words for each state. Copied from
// backend/src/modules/platform/insights/data-health/data-health.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { Tone } from '../tokens';
import type { AgeBucket, Fixer, MissingKey, UploadState } from './data-health-types';

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'peopleMissing' | 'daysToCheck' | 'requestsWaiting' | 'uploadErrors' | 'monthsOpen' | 'setupProblems';

export const DATA_HEALTH_WORDS: Record<Key, NumberWords> = {
  peopleMissing: { label: 'people have missing details', sentence: 'No joining date, manager, department or shift', rule: 'Active people with at least one of: no joining date, no department, no manager, a typed manager nobody matches, no shift while attendance applies, no attendance setup. Also people whose sign-in is switched off and whose employment has no end date: they are left out of the people working here, so they are listed here instead.' },
  daysToCheck: { label: 'attendance days to check', sentence: 'The system could not decide', rule: 'Days this year waiting for review, plus past working days with no attendance result for someone attendance applies to.' },
  requestsWaiting: { label: 'requests wait for a decision', sentence: 'Leave, fixes, moves, exits', rule: 'Attendance fix requests and leave requests still open, leave approved whose review step was never finished (Attendance does not record it as leave yet), plus department or role moves, legal holds, final settlement changes and record keeping rule changes waiting for a decision. Punch alerts are not requests and are not counted.' },
  uploadErrors: { label: 'uploads had errors', sentence: 'Attendance and asset files, last 90 days', rule: 'Attendance uploads in the last 90 days with rows that were wrong, clashed or did not apply. Asset files with errors are refused and never stored, so none can show here.' },
  monthsOpen: { label: 'months not closed', sentence: 'Their numbers can still change', rule: 'Months of this year that have ended and that HR has not closed, out of months that have ended. The current month is not counted.' },
  setupProblems: { label: 'setup problems', sentence: 'People or policies set up wrongly', rule: 'Open people setup problems plus open policy problems (two policies at once, a gap, or none at all).' },
};

export const FIXER_LABEL: Record<Fixer, string> = { HR: 'HR', ADMIN: 'Admin', MANAGER: 'Manager' };

export const BUCKETS: Array<{ key: AgeBucket; label: string; tone: Tone }> = [
  { key: 'today', label: 'Today', tone: 'info' },
  { key: 'oneToThree', label: '1 to 3 days', tone: 'accent' },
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
  WORKED: { label: 'Worked', tone: 'success' },
  ERRORS: { label: 'Had errors', tone: 'danger' },
  WAITING: { label: 'Waiting for approval', tone: 'info' },
  IN_PROGRESS: { label: 'Still running', tone: 'neutral' },
  CHECK_AGAIN: { label: 'Needs a fresh look', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
