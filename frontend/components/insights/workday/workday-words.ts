// Dashboard 03 (Workday): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/workday/workday.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'workingNow' | 'onBreakNow' | 'workedAverage' | 'breakAverage' | 'forgotThisWeek' | 'meetingsThisWeek';

export const WORKDAY_WORDS: Record<Key, NumberWords> = {
  workingNow: { label: 'are working now', sentence: 'Started work and not on a break', rule: 'People whose workday is running and who are not on a break, in a meeting or away.' },
  onBreakNow: { label: 'are on a break', sentence: 'Right now', rule: 'People on a break right now. Meetings are not breaks.' },
  workedAverage: { label: 'worked yesterday', sentence: 'Average per person, includes meetings', rule: 'Work time per person whose day ended normally. Includes meetings and idle time, not breaks.' },
  breakAverage: { label: 'break time yesterday', sentence: 'Average per person', rule: 'Break time per person whose day ended normally. Meetings are not counted as breaks.' },
  forgotThisWeek: { label: 'forgot to end their day', sentence: 'The system closed it for them this week', rule: 'Days, Monday to today, that ended because the system closed the workday. A person archived is not counted.' },
  meetingsThisWeek: { label: 'in meetings this week', sentence: 'Everyone together', rule: 'Finished meetings, Monday to today. Cancelled meetings and days the system closed are not counted.' },
};

export const NOW_ONLY = 'This shows what people are doing right now, so it is shown for today only.';

export const FORGOT_HOW = {
  DAY_END: 'At the end of the day',
  STOP_TIME: 'At the company stop time',
  OTHER: 'By the system',
} as const;

export const PERSON_NOTE = {
  OPEN: 'Day still open',
  CLOSED_BY_SYSTEM: 'Closed by the system',
} as const;
