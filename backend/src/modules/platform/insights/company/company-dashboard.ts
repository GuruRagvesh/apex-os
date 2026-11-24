import { countLongRunningTimers, formatTrackedHours, longRunningTimersSubLabel } from '../insights-shared.definitions';
import { isRunning, type ProjectRow } from '../projects/projects.definitions';
import type { DepartmentRef } from '../attendance/attendance-insights.types';
import type { CompanyDashboardData } from './company-insights.types';
import {
  NOT_AVAILABLE,
  companyFlags,
  isOverWait,
  isPendingApproval,
  waitingSince,
  type ReviewCycleRow,
} from './company.definitions';

/**
 * Dashboard 09 (Business Overview) in the Night Blue layout. Pure: the service
 * loads the rows (already narrowed to the reader's scope and filters), this
 * file only counts them with the rules in company.definitions.ts.
 */

/** One ASSIGNEE, countsAsWork = true timer row of a person in view, started in the period. */
export interface HoursLog {
  startedAt: Date;
  endedAt: Date | null;
  durationSeconds: number | null;
  project: { id: string; name: string } | null;
}

/** One ticket with status REVIEW in view. */
export interface ReviewTicket {
  status: string;
  reviewStartedAt: Date | null;
  submittedAt: Date | null;
  latestCycle: ReviewCycleRow | null;
  /** The owner's department; for a ticket nobody owns, the ticket's own department. */
  department: DepartmentRef;
}

export interface CompanyDashboardInput {
  period: CompanyDashboardData['period'];
  now: Date;
  /** Company today: Active Projects and Pending Approval are "now", whatever the period. */
  today: string;
  /** Seconds from `start` to now, never negative (TVAService.elapsedSeconds). */
  elapsedSeconds: (start: Date) => number;
  /** Projects in view (any status); only running ones are counted. */
  projects: ProjectRow[];
  logs: HoursLog[];
  reviewTickets: ReviewTicket[];
}

const byName = (a: { name: string | null }, b: { name: string | null }) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });

/** Closed rows count their stored duration; a running row counts to now (getEmployeeWorkSecondsMany). */
export function logSeconds(log: HoursLog, elapsedSeconds: (start: Date) => number): number {
  return log.endedAt ? (log.durationSeconds ?? 0) : elapsedSeconds(log.startedAt);
}

export function buildCompanyDashboard(input: CompanyDashboardInput): Omit<CompanyDashboardData, 'filters'> {
  // ── Total Hours, and its split by project ("No project" included) ───────
  const byProject = new Map<string, { id: string | null; name: string | null; seconds: number }>();
  let seconds = 0;
  // The period's rows only: the same rows that make up Total Hours.
  const longRunningTimers = countLongRunningTimers(input.logs, input.now);
  for (const log of input.logs) {
    const s = logSeconds(log, input.elapsedSeconds);
    seconds += s;
    const key = log.project?.id ?? '';
    const row = byProject.get(key) ?? { id: log.project?.id ?? null, name: log.project?.name ?? null, seconds: 0 };
    row.seconds += s;
    byProject.set(key, row);
  }

  // ── Pending Approval, by department ("No department" included) ─────────
  const pending = input.reviewTickets.filter((t) => isPendingApproval(t.status, t.latestCycle));
  const departments = new Map<string, DepartmentRef & { waiting: number; overWait: number }>();
  let overWait = 0;
  for (const t of pending) {
    const over = isOverWait(waitingSince(t.latestCycle, t), input.now);
    if (over) overWait += 1;
    const key = t.department.id ?? '';
    const row = departments.get(key) ?? { id: t.department.id, name: t.department.name, waiting: 0, overWait: 0 };
    if (over) row.overWait += 1;
    else row.waiting += 1;
    departments.set(key, row);
  }
  const pendingByDepartment = [...departments.values()].sort(
    (a, b) => b.waiting + b.overWait - (a.waiting + a.overWait) || byName(a, b),
  );

  return {
    period: input.period,
    kpis: {
      businesses: null,
      activeAccounts: null,
      activeProjects: input.projects.filter((p) => isRunning(p, input.today)).length,
      totalHours: { seconds, text: formatTrackedHours(seconds), longRunningTimers, subLabel: longRunningTimersSubLabel(longRunningTimers) },
      outputsDelivered: null,
      pendingApproval: { value: pending.length, overWait },
    },
    charts: { pendingByDepartment },
    hoursByProject: [...byProject.values()].sort((a, b) => b.seconds - a.seconds || byName(a, b)),
    notAvailable: { ...NOT_AVAILABLE },
    flags: companyFlags({ longRunningTimers, pendingOverWait: overWait, pendingByDepartment }),
  };
}
