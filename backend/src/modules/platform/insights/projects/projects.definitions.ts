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

// ── Night Blue dashboard: 05 Accounts and Projects ─────────────────────────

/**
 * Hours on a ticket ("Elapsed Hours", owner decision C1, 21 Nov 2026): the
 * ticket's ASSIGNEE ticket_time_logs rows with countsAsWork = true; a closed
 * row counts its durationSeconds, a running row (endedAt null) counts to now.
 * The same rule as TicketLedgerService.getEmployeeWorkSecondsMany
 * (ticket-ledger.service.ts:478-493). Never derived from start/submit times.
 */
export const HOURS_OWNER_TYPE = 'ASSIGNEE';

/** Seconds one timer row counts: a closed row its stored duration, a running row up to `now` (TVAService.elapsedSeconds). */
export function logSeconds(log: { startedAt: Date; endedAt: Date | null; durationSeconds: number | null }, now: Date): number {
  if (log.endedAt) return log.durationSeconds ?? 0;
  return Math.max(0, Math.floor((now.getTime() - log.startedAt.getTime()) / 1000));
}

/** KPI keys of the Night Blue dashboard, in hero order (SPEC 05). */
export const PROJECTS_KPI_KEYS = ['activeAccounts', 'activeProjects', 'totalHours', 'outputsDelivered', 'projectsBehind', 'unassignedHours'] as const;
export type ProjectsKpiKey = (typeof PROJECTS_KPI_KEYS)[number];

/** Chart keys of the Night Blue dashboard, in slot order 1-6 (SPEC 05). */
export const PROJECTS_CHART_KEYS = [
  'hoursByMonth',
  'hoursByAccount',
  'hoursByDepartment',
  'hoursVsOutputs',
  'activeProjectsTrend',
  'projectsBehindByDepartment',
] as const;
export type ProjectsChartKey = (typeof PROJECTS_CHART_KEYS)[number];

/**
 * The words on the Night Blue dashboard. Labels are the SPEC's, word for word.
 *
 * Status: PROPOSED. Rules marked NEW are new definitions awaiting owner approval.
 */
export const PROJECTS_DASHBOARD_NUMBERS: NumberDefinition[] = [
  { id: 'activeAccounts', label: 'Active Accounts', info: 'Not available yet: Apex has no accounts.', rule: 'Not available yet: the schema has no Account model and tickets/projects carry no account.' },
  { id: 'activeProjects', label: 'Active Projects', info: 'Active projects that have started, right now.', rule: 'The existing "running" rule (isRunning): status ACTIVE and no start day or a start day today or earlier. Counted now, whatever the period.' },
  { id: 'totalHours', label: 'Total Hours', info: 'Tracked ticket time (Elapsed Hours) started in the period.', rule: 'NEW (period attribution): the Elapsed Hours timer rows (ASSIGNEE, countsAsWork = true, a running row to now) of people in scope, each row counted whole on the company day it started. Running timers over LONG_RUNNING_TIMER_HOURS are included and flagged.' },
  { id: 'outputsDelivered', label: 'Outputs Delivered', info: 'Not available yet: Apex records no outputs.', rule: 'Not available yet: the schema has no Deliverable model and no output quantity.' },
  { id: 'projectsBehind', label: 'Projects Behind', info: 'Active projects with an overdue ticket, or past their planned end.', rule: 'The existing "behind" rule (isBehind): running, and an overdue open ticket or a planned end day that has passed. Counted now.' },
  { id: 'unassignedHours', label: 'Unassigned Hours', info: 'Total Hours on tickets that have no project.', rule: 'NEW: the Total Hours rows whose ticket has no project (tickets.projectId is null). The "No project" group in every hours chart.' },
];

export const PROJECTS_DASHBOARD_CHARTS: NumberDefinition[] = [
  { id: 'hoursByMonth', label: 'Hours by Month and Account', info: 'Total Hours by month (or day), in a project or not. No accounts yet.', rule: 'Total Hours per bucket, split into hours on tickets in a project and "No project". The account split needs an Account model.' },
  { id: 'hoursByAccount', label: 'Hours by Account', info: 'Not available yet: Apex has no accounts.', rule: 'Not available yet: needs an Account model and an account on tickets or projects.' },
  { id: 'hoursByDepartment', label: 'Hours by Department and Account', info: 'Total Hours by department of the person who worked them.', rule: 'Total Hours per department of the person on the timer row ("No department" when none), split into in a project and "No project". Account not available yet.' },
  { id: 'hoursVsOutputs', label: 'Hours vs Outputs by Account', info: 'Not available yet: no accounts and no outputs.', rule: 'Not available yet: needs an Account model and a Deliverable/output quantity.' },
  { id: 'activeProjectsTrend', label: 'Active Projects Trend', info: 'Active projects on the last counted day of each month (or day).', rule: 'NEW: projects with status ACTIVE today whose start day (creation day when none) is on or before the bucket\'s last counted day. No status history is stored, so a project finished or paused since is not counted in earlier buckets.' },
  { id: 'projectsBehindByDepartment', label: 'Projects Behind by Department', info: 'Active projects behind and on track, by project department.', rule: 'Running projects by the project\'s department ("No department" when none), split into behind and on track. Counted now.' },
];

/** Why a card shows "—" or "Not available yet" (one line each in docs/insights/NOT_AVAILABLE.md). */
export const PROJECTS_NOT_AVAILABLE = {
  activeAccounts: 'needs an Account model (no account table, no tickets/projects.accountId)',
  outputsDelivered: 'needs a Deliverable model or an output quantity on tickets',
  hoursByAccount: 'needs an Account model and an account on tickets or projects',
  hoursVsOutputs: 'needs an Account model and a Deliverable model / output quantity',
} as const;

/**
 * "Needs attention" rules. The server decides every flag from these; the page
 * only draws what it is sent.
 *
 * Status: PROPOSED, awaiting owner approval (the thresholds are a first
 * proposal). Total Hours uses the shared long-running timer rule
 * (insights-shared.definitions.ts LONG_RUNNING_TIMER_HOURS), not a number here.
 */
export const PROJECTS_FLAG_RULES = {
  /** Unassigned Hours is flagged when it is at least this share of Total Hours. */
  unassignedAtLeastShare: 0.5,
  /** Projects Behind is flagged when at least this share of active projects is behind. */
  behindAtLeastShare: 0.25,
  /** "Projects Behind by Department" is flagged when any department has at least this share of its active projects behind. */
  departmentBehindAtLeastShare: 0.5,
} as const;

export const PROJECTS_FLAG_TEXT: Partial<Record<ProjectsKpiKey | ProjectsChartKey, string>> = {
  totalHours: 'At least one timer has been running for more than 10 hours.',
  unassignedHours: 'Half or more of the hours are on tickets with no project.',
  projectsBehind: 'A quarter or more of active projects are behind.',
  hoursByDepartment: 'Some hours were worked by people with no department.',
  projectsBehindByDepartment: 'A department has half or more of its active projects behind.',
};

export interface ProjectsFlagInput {
  longRunningTimers: number;
  totalSeconds: number;
  unassignedSeconds: number;
  activeProjects: number;
  projectsBehind: number;
  hoursByDepartment: Array<{ id: string | null; projectSeconds: number; noProjectSeconds: number }>;
  behindByDepartment: Array<{ behind: number; onTrack: number }>;
}

/** Applies PROJECTS_FLAG_RULES. Not-available cards are never flagged. */
export function projectsFlags(input: ProjectsFlagInput): Record<ProjectsKpiKey | ProjectsChartKey, boolean> {
  const r = PROJECTS_FLAG_RULES;
  return {
    activeAccounts: false,
    activeProjects: false,
    totalHours: input.longRunningTimers > 0,
    outputsDelivered: false,
    projectsBehind: input.activeProjects > 0 && input.projectsBehind >= input.activeProjects * r.behindAtLeastShare,
    unassignedHours: input.totalSeconds > 0 && input.unassignedSeconds >= input.totalSeconds * r.unassignedAtLeastShare,
    hoursByMonth: false,
    hoursByAccount: false,
    hoursByDepartment: input.hoursByDepartment.some((d) => d.id == null && d.projectSeconds + d.noProjectSeconds > 0),
    hoursVsOutputs: false,
    activeProjectsTrend: false,
    projectsBehindByDepartment: input.behindByDepartment.some(
      (d) => d.behind + d.onTrack > 0 && d.behind >= (d.behind + d.onTrack) * r.departmentBehindAtLeastShare,
    ),
  };
}

export const PROJECT_DEFINITIONS = {
  numbers: PROJECT_NUMBERS,
  dashboard: PROJECTS_DASHBOARD_NUMBERS,
  charts: PROJECTS_DASHBOARD_CHARTS,
  flagRules: PROJECTS_FLAG_RULES,
  notAvailable: PROJECTS_NOT_AVAILABLE,
  status: 'PROPOSED' as const,
};
