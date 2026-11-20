// Dashboard 03 (Workday): the label and the one-line explanation ("i") for
// each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/workday/workday.definitions.ts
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

type Key = 'workingNow' | 'onBreakNow' | 'workedAverage' | 'breakAverage' | 'forgotThisWeek' | 'meetingsThisWeek';

export const WORKDAY_WORDS: Record<Key, NumberWords> = {
  workingNow: { label: 'Working now', info: 'Workday running, not on a break, in a meeting or away.' },
  onBreakNow: { label: 'On break', info: 'On a break right now. Meetings are not breaks.' },
  workedAverage: { label: 'Avg. hours', info: 'Average work time per person yesterday, meetings included.' },
  breakAverage: { label: 'Avg. break', info: 'Average break time per person yesterday.' },
  forgotThisWeek: { label: 'Auto-closed days', info: 'Days this week the system ended because nobody ended them.' },
  meetingsThisWeek: { label: 'Meeting hours', info: 'Time in finished meetings this week, everyone together.' },
};

export const WORKDAY_CARDS = {
  now: { title: 'Right now', info: 'Everyone who started work today, by what they are doing now.' },
  startStop: { title: 'Start and end times', info: 'People who started and stopped work per half hour yesterday.' },
  split: { title: 'Time split', info: 'Average work, meeting and break time per person each day this week.' },
  breaks: { title: 'Breaks: planned vs actual', info: 'Planned and actual break minutes by kind of break, this week.' },
  people: { title: 'By person', info: 'Each employee’s day yesterday, A to Z. Worked includes meetings.' },
  forgot: { title: 'Auto-closed days', info: 'Days the system ended this week, A to Z. Their hours need a check.' },
} satisfies Record<string, CardWords>;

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
