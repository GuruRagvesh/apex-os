// Dashboard 05 (Projects): the label and the one-line explanation ("i") for
// each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/projects/projects.definitions.ts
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

type Key = 'running' | 'onTrack' | 'behind' | 'endThisMonth' | 'openTickets' | 'finishedThisYear';

export const PROJECT_WORDS: Record<Key, NumberWords> = {
  running: { label: 'Active', info: 'Active projects that have started. On hold and finished are not counted.' },
  onTrack: { label: 'On track', info: 'Active projects with no overdue ticket and planned end not passed.' },
  behind: { label: 'Delayed', info: 'Active projects with an overdue ticket, or past their planned end.' },
  endThisMonth: { label: 'Due this month', info: 'Active projects whose planned end falls in this month.' },
  openTickets: { label: 'Open tickets', info: 'Tickets not started, in progress or in review, in active projects.' },
  finishedThisYear: { label: 'Completed', info: 'Not counted yet: a project does not record the day it was finished.' },
};

export const PROJECT_CARDS = {
  progress: { title: 'Progress', info: 'Tickets completed, out of all tickets in each active project.' },
  dueSoon: { title: 'Due soon', info: 'Active projects whose planned end is in the next 30 days.' },
  stage: { title: 'Current stage', info: 'Each active project’s current stage and its end date.' },
  overdue: { title: 'Overdue by project', info: 'Overdue tickets, out of each project’s open tickets.' },
  planned: { title: 'Planned vs actual end', info: 'Active projects against their planned end date.' },
  members: { title: 'People by project', info: 'Employees in each active project, A to Z.' },
} satisfies Record<string, CardWords>;

/** Member roles as the Projects screen names them (projects.service.ts VALID_MEMBER_ROLES). */
export const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  LEAD: 'Lead',
  DEVELOPER: 'Developer',
  REVIEWER: 'Reviewer',
  OBSERVER: 'Observer',
  MEMBER: 'Member',
};

export const TEAM_VIEW_NOTE = 'Scope: My departments and my projects';
