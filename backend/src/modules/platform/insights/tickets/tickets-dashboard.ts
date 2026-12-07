import { EMPTY_GROUP_LABEL, formatTrackedHours, longRunningTimersSubLabel } from '../insights-shared.definitions';
import { OTHER_WORK_TYPES, WORK_NOT_AVAILABLE, WORK_TYPE_SLICES, reworkRate, workFlags } from './tickets.definitions';
import type { WorkDashboardData, WorkPeriodKind } from './tickets-insights.types';

/**
 * Dashboard 04 (Work and Output) in the Night Blue layout. Pure: the service
 * reads the rows (already narrowed to the reader's scope and filters) and
 * this file only adds them up.
 */

/** One worker timer row (ASSIGNEE, countsAsWork = true), already measured by workSeconds(). */
export interface WorkLog {
  userId: string;
  ticketId: string;
  /** Company date the row started on, 'yyyy-MM-dd'. */
  startDate: string;
  seconds: number;
}

export interface WorkDashboardInput {
  period: { kind: WorkPeriodKind; key: string; from: string; to: string; until: string };
  /** The financial year holding the period, and the last day counted in it. */
  fy: { label: string; from: string; to: string; months: string[]; until: string };
  /** The period's rows only (started from period.from to period.until). */
  logs: WorkLog[];
  /** Long-running timers among those rows (countLongRunningTimers). */
  longRunningTimers: number;
  /** Seconds per month of the financial year reached so far ('yyyy-MM'); a missing month is 0. */
  monthSeconds: Record<string, number>;
  /** The ticket's kind of work (TaskType), or null when the ticket has none. */
  workTypeOf: (ticketId: string) => { id: string; name: string } | null;
  /** The department of the person on the timer, or null when they have none. */
  departmentOf: (userId: string) => { id: string; name: string } | null;
  pendingApproval: number;
  /** Tickets completed in the period. */
  completed: Array<{ reworkCount: number }>;
  filters: WorkDashboardData['filters'];
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

/** Groups seconds by a key; the empty group (null ref) keeps id null and its "No …" name. */
function groupSeconds(logs: WorkLog[], refOf: (log: WorkLog) => { id: string; name: string } | null, emptyName: string) {
  const groups = new Map<string, { id: string | null; name: string; seconds: number }>();
  for (const log of logs) {
    const ref = refOf(log);
    const key = ref?.id ?? '';
    const group = groups.get(key) ?? { id: ref?.id ?? null, name: ref?.name ?? emptyName, seconds: 0 };
    group.seconds += log.seconds;
    groups.set(key, group);
  }
  return [...groups.values()];
}

const byName = (a: { id: string | null; name: string }, b: { id: string | null; name: string }) =>
  // The empty group goes last.
  (a.id == null ? 1 : 0) - (b.id == null ? 1 : 0) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/**
 * The donut keeps the WORK_TYPE_SLICES biggest kinds of work; the rest are one
 * "Other types" slice. "No type" is always its own slice, so the total is unchanged.
 */
function foldSmallTypes(groups: Array<{ id: string | null; name: string; seconds: number }>) {
  const named = groups.filter((g) => g.id != null);
  const empty = groups.filter((g) => g.id == null);
  if (named.length <= WORK_TYPE_SLICES) return [...named, ...empty];
  const rest = named.slice(WORK_TYPE_SLICES);
  return [...named.slice(0, WORK_TYPE_SLICES), { id: OTHER_WORK_TYPES.id, name: OTHER_WORK_TYPES.name, seconds: sum(rest.map((g) => g.seconds)) }, ...empty];
}

export function buildWorkDashboard(input: WorkDashboardInput): WorkDashboardData {
  const { period, fy } = input;
  const inPeriod = input.logs;
  const longRunningTimers = input.longRunningTimers;
  const totalSeconds = sum(inPeriod.map((l) => l.seconds));
  const rate = reworkRate(input.completed);

  const hoursByMonth = fy.months.map((key) => ({
    key,
    seconds: `${key}-01` <= fy.until ? input.monthSeconds[key] ?? 0 : null,
  }));

  const hoursByWorkType = foldSmallTypes(
    groupSeconds(inPeriod, (l) => input.workTypeOf(l.ticketId), EMPTY_GROUP_LABEL.type).sort((a, b) => b.seconds - a.seconds || byName(a, b)),
  );
  const hoursByDepartment = groupSeconds(inPeriod, (l) => input.departmentOf(l.userId), EMPTY_GROUP_LABEL.department)
    .sort(byName)
    .map((g) => ({ ...g, outputs: null }));

  return {
    period,
    kpis: {
      totalHours: { seconds: totalSeconds, text: formatTrackedHours(totalSeconds), longRunningTimers, subLabel: longRunningTimersSubLabel(longRunningTimers) },
      outputsDelivered: null,
      avgHoursPerOutput: null,
      pendingApproval: input.pendingApproval,
      automatableHours: null,
      reworkRate: rate,
    },
    charts: {
      hoursByMonth: { fy: fy.label, from: fy.from, to: fy.to, rows: hoursByMonth },
      hoursByWorkType,
      hoursByDepartment,
      hoursVsOutputsByPerson: null,
      hoursPerOutputTrend: null,
      hoursByAutomationRating: null,
    },
    notAvailable: WORK_NOT_AVAILABLE,
    flags: workFlags({ longRunningTimers, pendingApproval: input.pendingApproval, reworkRate: rate }),
    filters: input.filters,
  };
}
