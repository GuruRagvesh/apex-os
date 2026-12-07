import { EMPTY_GROUP_LABEL, countLongRunningTimers, formatTrackedHours, longRunningTimersSubLabel, percentOf } from '../insights-shared.definitions';
import type { DashboardPeriodKind, DepartmentRef, SeriesBucket } from '../attendance/attendance-insights.types';
import { PROJECTS_NOT_AVAILABLE, projectsFlags } from './projects.definitions';
import type { DepartmentGroup, ProjectSplit, ProjectsDashboardData } from './projects-insights.types';

/**
 * Dashboard 05 (Accounts and Projects) in the Night Blue layout. Pure: the
 * service loads the rows, this file only adds them up.
 *
 * Empty groups (owner decision, 21 Nov 2026): hours on a ticket with no
 * project are the "No project" group, and rows with no department the
 * "No department" group. Neither is ever dropped, and every total equals the
 * sum of its groups, the empty group included.
 */

/** One Elapsed Hours timer row, already in scope and in the period. */
export interface HoursLog {
  userId: string;
  /** Tickets.projectId; null = "No project". */
  projectId: string | null;
  /** Company day the row started ('yyyy-MM-dd'). */
  businessDate: string;
  /** Seconds the row counts (projects.definitions logSeconds). */
  seconds: number;
  startedAt: Date;
  /** Null while the timer is still running. */
  endedAt: Date | null;
}

/** A project in view with status ACTIVE (other statuses never reach here). */
export interface ProjectFacts {
  id: string;
  department: DepartmentRef;
  /** The existing isRunning rule, today. */
  running: boolean;
  /** The existing isBehind rule, today. */
  behind: boolean;
  /** Start day, or the creation day when no start day is set ('yyyy-MM-dd'). */
  activeFrom: string;
}

export interface ProjectsDashboardInput {
  kind: DashboardPeriodKind;
  from: string;
  to: string;
  until: string;
  key: string;
  today: string;
  now: Date;
  /** Chart 1 and 5: one bucket per day ('yyyy-MM-dd') or per month ('yyyy-MM'). */
  series: { bucket: SeriesBucket; keys: string[] };
  /** Rows for chart 1, from the first bucket to `until`. The KPIs and chart 3 count only rows from `from`. */
  logs: HoursLog[];
  departmentOf: (userId: string) => DepartmentRef;
  projects: ProjectFacts[];
}

const departmentKey = (ref: DepartmentRef) => ref.id ?? '';
const groupOf = (ref: DepartmentRef): DepartmentGroup => ({ id: ref.id, name: ref.name, label: ref.id ? ref.name ?? EMPTY_GROUP_LABEL.department : EMPTY_GROUP_LABEL.department });
/** A to Z by name; the empty group last. */
const byGroup = (a: DepartmentGroup, b: DepartmentGroup) =>
  (a.id == null ? 1 : 0) - (b.id == null ? 1 : 0) || a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });

function split(logs: HoursLog[]): ProjectSplit {
  let projectSeconds = 0;
  let noProjectSeconds = 0;
  for (const l of logs) {
    if (l.projectId) projectSeconds += l.seconds;
    else noProjectSeconds += l.seconds;
  }
  return { projectSeconds, noProjectSeconds };
}

/** Last day of a bucket: the day itself, or the month's last day. */
function bucketEnd(key: string, bucket: SeriesBucket): string {
  if (bucket === 'day') return key;
  const [y, m] = key.split('-').map(Number);
  return `${key}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

const bucketOf = (date: string, bucket: SeriesBucket) => (bucket === 'day' ? date : date.slice(0, 7));

export function buildProjectsDashboard(input: ProjectsDashboardInput): Omit<ProjectsDashboardData, 'filters'> {
  const { bucket, keys } = input.series;

  // ── Hours ─────────────────────────────────────────────────────────────
  // Today: chart 1 shows the week so far; the KPIs and chart 3 are the day only.
  const periodLogs = input.logs.filter((l) => l.businessDate >= input.from && l.businessDate <= input.until);
  const total = split(periodLogs);
  const totalSeconds = total.projectSeconds + total.noProjectSeconds;
  const longRunningTimers = countLongRunningTimers(periodLogs, input.now);

  const reached = (key: string) => (bucket === 'day' ? key : `${key}-01`) <= input.until;
  const logsByBucket = new Map<string, HoursLog[]>();
  for (const l of input.logs) {
    const k = bucketOf(l.businessDate, bucket);
    const list = logsByBucket.get(k);
    if (list) list.push(l);
    else logsByBucket.set(k, [l]);
  }
  const hoursRows = keys.map((key) =>
    reached(key) ? { key, ...split(logsByBucket.get(key) ?? []) } : { key, projectSeconds: null, noProjectSeconds: null },
  );

  const byDepartment = new Map<string, { ref: DepartmentRef; logs: HoursLog[] }>();
  for (const l of periodLogs) {
    const ref = input.departmentOf(l.userId);
    const g = byDepartment.get(departmentKey(ref)) ?? { ref, logs: [] };
    g.logs.push(l);
    byDepartment.set(departmentKey(ref), g);
  }
  const hoursByDepartment = [...byDepartment.values()].map(({ ref, logs }) => ({ ...groupOf(ref), ...split(logs) })).sort(byGroup);

  // ── Projects (counted today) ──────────────────────────────────────────
  const running = input.projects.filter((p) => p.running);
  const behind = running.filter((p) => p.behind).length;
  const byProjectDepartment = new Map<string, DepartmentGroup & { behind: number; onTrack: number }>();
  for (const p of running) {
    const k = departmentKey(p.department);
    const row = byProjectDepartment.get(k) ?? { ...groupOf(p.department), behind: 0, onTrack: 0 };
    if (p.behind) row.behind += 1;
    else row.onTrack += 1;
    byProjectDepartment.set(k, row);
  }
  const projectsBehindByDepartment = [...byProjectDepartment.values()].sort(byGroup);

  const trendRows = keys.map((key) => {
    if (!reached(key)) return { key, active: null };
    const end = bucketEnd(key, bucket);
    const last = end < input.until ? end : input.until;
    return { key, active: input.projects.filter((p) => p.activeFrom <= last).length };
  });

  return {
    period: { kind: input.kind, from: input.from, to: input.to, until: input.until, key: input.key },
    today: input.today,
    kpis: {
      activeAccounts: null,
      activeProjects: running.length,
      totalHours: { seconds: totalSeconds, text: formatTrackedHours(totalSeconds), longRunningTimers, subLabel: longRunningTimersSubLabel(longRunningTimers) },
      outputsDelivered: null,
      projectsBehind: { value: behind, of: running.length, percent: percentOf(behind, running.length) },
      unassignedHours: { seconds: total.noProjectSeconds, ofSeconds: totalSeconds, percent: percentOf(total.noProjectSeconds, totalSeconds) },
    },
    charts: {
      hoursByMonth: { bucket, rows: hoursRows },
      hoursByAccount: null,
      hoursByDepartment,
      hoursVsOutputs: null,
      activeProjectsTrend: { bucket, rows: trendRows },
      projectsBehindByDepartment,
    },
    notAvailable: { ...PROJECTS_NOT_AVAILABLE },
    flags: projectsFlags({
      longRunningTimers,
      totalSeconds,
      unassignedSeconds: total.noProjectSeconds,
      activeProjects: running.length,
      projectsBehind: behind,
      hoursByDepartment,
      behindByDepartment: projectsBehindByDepartment,
    }),
  };
}
