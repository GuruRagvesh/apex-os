import { EMPTY_GROUP_LABEL, countLongRunningTimers, longRunningTimersSubLabel, percentOf } from '../insights-shared.definitions';
import type { DashboardPeriodKind, DashboardSpan, DepartmentRef, SeriesBucket } from '../attendance/attendance-insights.types';
import { splitCountedDay, workdayFlags, type CountedDaySplit, type DaySummary } from './workday.definitions';
import type { NowCounts, WorkdayDashboardData } from './workday-insights.types';

/**
 * Dashboard 03 in the Night Blue layout: six KPIs and six charts. Pure: the
 * service loads the rows, this file only adds them up with the rules in
 * workday.definitions.ts.
 */

export interface WorkdayPersonDay {
  userId: string;
  name: string;
  /** The person's department; { id: null } when the field is empty. */
  department: DepartmentRef;
  businessDate: string;
  summary: DaySummary;
}

export interface WorkdayDashboardInput {
  kind: DashboardPeriodKind;
  key: string;
  from: string;
  to: string;
  until: string;
  today: string;
  /** Charts 1 and 5: one bucket per day ('yyyy-MM-dd') or month ('yyyy-MM'). */
  series: { bucket: SeriesBucket; keys: string[] };
  /** KPIs 3-5 and charts 2-4. Today: the last full day. */
  hoursSpan: DashboardSpan;
  /** KPI 6 and chart 6. Today: Monday to today. */
  closedSpan: DashboardSpan;
  /** Every person-day on which work started, inside the loaded span, already narrowed to scope and filters. */
  days: WorkdayPersonDay[];
  /** Tracked seconds per `${userId}|${businessDate}` (timer start day). */
  trackedSeconds: Map<string, number>;
  /** Right now; null when the period does not include today. */
  now: NowCounts | null;
  /**
   * The tracked rows behind `trackedSeconds` (same key). Long-running timers
   * are counted only among the rows of the counted days shown under Avg Hours
   * Tracked, so a timer outside the period never flags it.
   */
  trackedRows: Array<{ key: string; startedAt: Date; endedAt: Date | null }>;
  /** The instant running timers are measured to. */
  at: Date;
}

type Counted = WorkdayPersonDay & { split: CountedDaySplit; meetingMinutes: number };

const toMinutes = (seconds: number) => Math.round(seconds / 60);
const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
const avgMinutes = (seconds: number[]) => (seconds.length ? Math.round(sum(seconds) / seconds.length / 60) : null);
const within = (span: DashboardSpan) => (d: { businessDate: string }) => d.businessDate >= span.from && d.businessDate <= span.to;
const byName = (a: { name: string | null }, b: { name: string | null }) => (a.name ?? '').localeCompare(b.name ?? '', 'en', { sensitivity: 'base' });

/** Empty department groups keep their place under "No department", listed last. */
export function departmentGroup(ref: DepartmentRef): DepartmentRef {
  return ref.id ? ref : { id: null, name: EMPTY_GROUP_LABEL.department };
}
const byDepartment = (a: DepartmentRef, b: DepartmentRef) => (a.id == null ? 1 : 0) - (b.id == null ? 1 : 0) || byName(a, b);

function groupBy<T>(items: T[], keyOf: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.values()];
}

export function buildWorkdayDashboard(input: WorkdayDashboardInput): Omit<WorkdayDashboardData, 'filters'> {
  const counted: Counted[] = input.days
    .filter((d) => d.businessDate <= input.until && d.summary.measured)
    .map((d) => ({
      ...d,
      department: departmentGroup(d.department),
      meetingMinutes: d.summary.meetingMinutes as number,
      split: splitCountedDay(
        { workedMinutes: d.summary.workedMinutes as number, breakMinutes: d.summary.breakMinutes as number, meetingMinutes: d.summary.meetingMinutes as number },
        input.trackedSeconds.get(`${d.userId}|${d.businessDate}`) ?? 0,
      ),
    }));
  const hours = counted.filter(within(input.hoursSpan));
  const hourKeys = new Set(hours.map((d) => `${d.userId}|${d.businessDate}`));
  const longRunningTimers = countLongRunningTimers(input.trackedRows.filter((r) => hourKeys.has(r.key)), input.at);

  // ── KPIs ──────────────────────────────────────────────────────────────
  const presentSeconds = sum(hours.map((d) => d.split.presentSeconds));
  const untrackedSeconds = sum(hours.map((d) => d.split.untrackedSeconds));
  const started = input.days.filter(within(input.closedSpan)).map((d) => ({ ...d, department: departmentGroup(d.department) }));
  const notClosed = started.filter((d) => d.summary.forgot);
  const howOf = (d: WorkdayPersonDay) =>
    d.summary.forgotReason === 'AUTO_CLOSE' ? 'dayEnd' : d.summary.forgotReason === 'POLICY_AUTO_STOP' ? 'stopTime' : 'other';

  // ── Charts 1 and 5: by day or by month ────────────────────────────────
  const reached = (key: string) => (input.series.bucket === 'day' ? key <= input.until : `${key}-01` <= input.until);
  const inBucket = (key: string) => counted.filter((d) => (input.series.bucket === 'day' ? d.businessDate === key : d.businessDate.startsWith(key)));
  const hoursByDay = input.series.keys.map((key) => {
    const rows = reached(key) ? inBucket(key) : [];
    return {
      key,
      presentMinutes: avgMinutes(rows.map((d) => d.split.presentSeconds)),
      trackedMinutes: avgMinutes(rows.map((d) => d.split.trackedSeconds)),
      days: rows.length,
    };
  });
  const untrackedTrend = input.series.keys.map((key) => {
    const rows = reached(key) ? inBucket(key) : [];
    return { key, untrackedMinutes: avgMinutes(rows.map((d) => d.split.untrackedSeconds)), days: rows.length };
  });

  // ── Chart 3: by department, chart 4: by person ────────────────────────
  const hoursByDepartment = groupBy(hours, (d) => d.department.id ?? '')
    .map((items) => ({
      ...items[0].department,
      presentMinutes: avgMinutes(items.map((d) => d.split.presentSeconds)),
      trackedMinutes: avgMinutes(items.map((d) => d.split.trackedSeconds)),
      days: items.length,
    }))
    .sort(byDepartment);
  const hoursByPerson = groupBy(hours, (d) => d.userId)
    .map((items) => ({
      userId: items[0].userId,
      name: items[0].name,
      department: items[0].department,
      presentMinutes: avgMinutes(items.map((d) => d.split.presentSeconds)) as number,
      trackedMinutes: avgMinutes(items.map((d) => d.split.trackedSeconds)) as number,
      days: items.length,
    }))
    .sort(byName);

  // ── Chart 6: sessions not closed by department ────────────────────────
  const notClosedByDepartment = groupBy(notClosed, (d) => d.department.id ?? '')
    .map((items) => ({
      ...items[0].department,
      dayEnd: items.filter((d) => howOf(d) === 'dayEnd').length,
      stopTime: items.filter((d) => howOf(d) === 'stopTime').length,
      other: items.filter((d) => howOf(d) === 'other').length,
    }))
    .sort((a, b) => b.dayEnd + b.stopTime + b.other - (a.dayEnd + a.stopTime + a.other) || byDepartment(a, b));

  const untrackedMinutes = hours.length ? toMinutes(untrackedSeconds) : null;

  return {
    period: { kind: input.kind, from: input.from, to: input.to, until: input.until, key: input.key },
    today: input.today,
    kpis: {
      workingNow: input.now ? input.now.working : null,
      onBreak: input.now ? input.now.onBreak : null,
      startedToday: input.now ? input.now.started : null,
      avgHoursPresent: { minutes: avgMinutes(hours.map((d) => d.split.presentSeconds)), days: hours.length, span: input.hoursSpan },
      avgHoursTracked: {
        minutes: avgMinutes(hours.map((d) => d.split.trackedSeconds)),
        days: hours.length,
        span: input.hoursSpan,
        longRunningTimers,
        subLabel: longRunningTimersSubLabel(longRunningTimers),
      },
      untrackedHours: {
        minutes: untrackedMinutes,
        presentMinutes: hours.length ? toMinutes(presentSeconds) : null,
        percentOfPresent: untrackedMinutes == null ? null : percentOf(untrackedMinutes, toMinutes(presentSeconds)),
        days: hours.length,
        span: input.hoursSpan,
      },
      sessionsNotClosed: { value: notClosed.length, daysStarted: started.length, span: input.closedSpan },
    },
    charts: {
      hoursByDay: { bucket: input.series.bucket, rows: hoursByDay },
      whereTheDayGoes: {
        span: input.hoursSpan,
        days: hours.length,
        split: hours.length
          ? {
              trackedMinutes: toMinutes(sum(hours.map((d) => d.split.trackedInDaySeconds))),
              meetingMinutes: toMinutes(sum(hours.map((d) => d.split.meetingUntrackedSeconds))),
              otherUntrackedMinutes: toMinutes(sum(hours.map((d) => d.split.otherUntrackedSeconds))),
              breakMinutes: toMinutes(sum(hours.map((d) => d.split.breakSeconds))),
            }
          : null,
      },
      hoursByDepartment: { span: input.hoursSpan, rows: hoursByDepartment },
      hoursByPerson: { span: input.hoursSpan, rows: hoursByPerson },
      untrackedTrend: { bucket: input.series.bucket, rows: untrackedTrend },
      notClosedByDepartment: { span: input.closedSpan, rows: notClosedByDepartment },
    },
    flags: workdayFlags({
      longRunningTimers,
      presentMinutes: toMinutes(presentSeconds),
      untrackedMinutes,
      sessionsNotClosed: notClosed.length,
      daysStarted: started.length,
      departments: hoursByDepartment,
      notClosedByDepartment,
    }),
  };
}
