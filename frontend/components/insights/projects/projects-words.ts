// Dashboard 05 (Projects): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/projects/projects.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'running' | 'onTrack' | 'behind' | 'endThisMonth' | 'openTickets' | 'finishedThisYear';

export const PROJECT_WORDS: Record<Key, NumberWords> = {
  running: { label: 'projects are running', sentence: 'Started and not finished', rule: 'Active projects whose start day has come. Projects on hold, finished, cancelled or archived are not counted.' },
  onTrack: { label: 'are on track', sentence: 'No overdue work', rule: 'Running projects with no overdue ticket whose planned end day has not passed.' },
  behind: { label: 'are behind', sentence: 'Have overdue work or passed their end date', rule: 'Running projects with at least one overdue ticket, or whose planned end day has passed.' },
  endThisMonth: { label: 'end this month', sentence: 'By their planned end date', rule: 'Running projects whose planned end day falls in this month, earlier days of the month included.' },
  openTickets: { label: 'tickets still open', sentence: 'Across all running projects', rule: 'Tickets not started, in progress or waiting for review, in running projects. Tickets still waiting for approval to be created are not counted.' },
  finishedThisYear: { label: 'finished this year', sentence: 'This company year', rule: 'Projects marked finished this year. A project does not record the day it was finished, so this cannot be counted yet.' },
};

/** Member roles as the Projects screen names them (projects.service.ts VALID_MEMBER_ROLES). */
export const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Owner',
  LEAD: 'Lead',
  DEVELOPER: 'Developer',
  REVIEWER: 'Reviewer',
  OBSERVER: 'Observer',
  MEMBER: 'Member',
};

export const TEAM_VIEW_NOTE = 'You are seeing: Projects of the departments you look after, and projects you are in';
