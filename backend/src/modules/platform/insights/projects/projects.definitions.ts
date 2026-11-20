/**
 * Dashboard 05 (Projects): every word, number and rule in one place, plus the
 * small pure functions that apply them to one project or one ticket.
 *
 * Ticket words are dashboard 04's, imported from ../tickets, so "open",
 * "finished" and "overdue" mean exactly the same on both pages:
 *  - open      = tickets.definitions isOpen (OPEN, IN_PROGRESS, REVIEW);
 *  - finished  = status DONE, or CLOSED after being done first (finishedAt);
 *  - overdue   = open, and the server timing rule
 *                (TicketTimingService.getTimingState) says overdue with a due
 *                time: the same test tickets-insights.service.ts applies.
 *
 * Project fields (prisma/schema.prisma model Project): status (ProjectStatus:
 * ACTIVE, ON_HOLD, COMPLETED, CANCELLED, ARCHIVED), startDate, endDate.
 * Project dates are picked as a calendar day on the Projects screen and sent
 * as UTC midnight of that day (ProjectsScreen.tsx:391,
 * ProjectDetailScreen.tsx:374), so the planned day is the UTC calendar date.
 *
 * Status: PROPOSED. Nothing here is an approved KPI.
 */
import { businessDateOf } from '../insights-period';
import { finishedAt, isOpen, type TicketRow, type TimingAnswer } from '../tickets/tickets.definitions';

/** A project being worked on. ON_HOLD is paused, not running. */
export const RUNNING_STATUS = 'ACTIVE';
export const ON_HOLD_STATUS = 'ON_HOLD';
/** The only status that means the work was finished (CANCELLED and ARCHIVED were not). */
export const FINISHED_STATUS = 'COMPLETED';

/** Stage statuses (ProjectStage.status, projects.service.ts:9). */
export const STAGE_NOW = 'ACTIVE';
export const STAGE_DONE = ['COMPLETED', 'SKIPPED'] as const;

/** "What is due soon?": today and the 29 days after it. */
export const DUE_SOON_DAYS = 30;

export interface ProjectRow {
  status: string;
  startDate: Date | null;
  endDate: Date | null;
}

/** A stored project date back to its planned calendar day ('yyyy-MM-dd'), or null. */
export function plannedDay(value: Date | null | undefined): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return businessDateOf(value);
}

/**
 * Running = started and not finished: status ACTIVE, and no start date or a
 * start date that is today or earlier. A project starting later is not
 * running yet; ON_HOLD is paused; COMPLETED is finished; CANCELLED and
 * ARCHIVED are not counted at all.
 */
export function isRunning(p: ProjectRow, today: string): boolean {
  if (p.status !== RUNNING_STATUS) return false;
  const start = plannedDay(p.startDate);
  return start == null || start <= today;
}

/** The planned end day is before today (the end day itself still counts as on time). */
export function endPassed(p: Pick<ProjectRow, 'endDate'>, today: string): boolean {
  const end = plannedDay(p.endDate);
  return end != null && end < today;
}

/** Behind = running and (has an overdue open ticket, or its planned end day has passed). */
export function isBehind(p: ProjectRow, overdueTickets: number, today: string): boolean {
  return isRunning(p, today) && (overdueTickets > 0 || endPassed(p, today));
}

/** Dashboard 04's "finished": DONE (even with no time recorded), or CLOSED after being done first. */
export function isTicketDone(t: TicketRow): boolean {
  return t.status === 'DONE' || finishedAt(t) != null;
}

/**
 * Tickets that count for "N of N tickets done": open work and finished work.
 * Left out: tickets still waiting for approval to be created, refused ones,
 * and tickets closed without being done (cancelled).
 */
export function countsForProgress(t: TicketRow): boolean {
  return isOpen(t) || isTicketDone(t);
}

/** Dashboard 04's overdue test (tickets-insights.service.ts, `a.timing.isOverdue && a.timing.dueAt`). */
export function isOverdueOpen(t: Pick<TicketRow, 'status'>, timing: Pick<TimingAnswer, 'isOverdue' | 'dueAt'>): boolean {
  return isOpen(t) && timing.isOverdue && timing.dueAt != null;
}

export interface StageRow {
  id: string;
  name: string;
  order: number;
  status: string;
  endDate: Date | null;
}

/**
 * The step a project is at: its in-progress stage (status ACTIVE) with the
 * lowest order. Null when no stage is in progress. Stages are expected in
 * order (order, then creation), so the first ACTIVE one wins a tie.
 */
export function currentStage<S extends StageRow>(stages: S[]): S | null {
  let best: S | null = null;
  for (const s of stages) {
    if (s.status !== STAGE_NOW) continue;
    if (!best || s.order < best.order) best = s;
  }
  return best;
}

export function stagesDone(stages: Array<Pick<StageRow, 'status'>>): number {
  return stages.filter((s) => (STAGE_DONE as readonly string[]).includes(s.status)).length;
}

/** Whole days from one calendar day to a later one. */
export function daysFrom(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export interface NumberDefinition {
  id: string;
  /** One to three words under the number on screen. */
  label: string;
  /** One line (under 90 characters) shown by the "i" next to the number. */
  info: string;
  /** How it is counted, in plain words. Not shown on screen. */
  rule: string;
}

export const PROJECT_NUMBERS: NumberDefinition[] = [
  { id: 'running', label: 'Active', info: 'Active projects that have started. On hold and finished are not counted.', rule: 'Active projects whose start day has come. Projects on hold, finished, cancelled or archived are not counted.' },
  { id: 'onTrack', label: 'On track', info: 'Active projects with no overdue ticket and planned end not passed.', rule: 'Running projects with no overdue ticket whose planned end day has not passed.' },
  { id: 'behind', label: 'Delayed', info: 'Active projects with an overdue ticket, or past their planned end.', rule: 'Running projects with at least one overdue ticket, or whose planned end day has passed.' },
  { id: 'endThisMonth', label: 'Due this month', info: 'Active projects whose planned end falls in this month.', rule: 'Running projects whose planned end day falls in this month, earlier days of the month included.' },
  { id: 'openTickets', label: 'Open tickets', info: 'Tickets not started, in progress or in review, in active projects.', rule: 'Tickets not started, in progress or waiting for review, in running projects. Tickets still waiting for approval to be created are not counted.' },
  { id: 'finishedThisYear', label: 'Completed', info: 'Not counted yet: a project does not record the day it was finished.', rule: 'Projects marked finished this year. A project does not record the day it was finished, so this cannot be counted yet.' },
];

export const FINISHED_THIS_YEAR_REASON = 'A project does not record the day it was finished, so finished projects cannot be placed in a year.';
export const FINISHED_LATE_REASON = 'A project does not record the day it was finished, so finished projects cannot be compared with their planned end.';

export const PROJECT_DEFINITIONS = { numbers: PROJECT_NUMBERS, status: 'PROPOSED' as const };
