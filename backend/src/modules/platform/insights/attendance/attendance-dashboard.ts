import { addDays } from '../insights-period';
import { attendanceFlags } from './attendance.definitions';
import type { DayFacts } from './attendance-day';
import type {
  AttendanceDashboardData,
  DashboardPeriodKind,
  DashboardSpan,
  DepartmentRef,
  SeriesBucket,
} from './attendance-insights.types';

/**
 * Dashboard 01 in the Night Blue layout: six KPIs and six charts from stored
 * day records. Pure: the service loads the rows, this file only counts them,
 * with the same per-day facts (classifyDay) the older pages use.
 */

export interface DashboardDay {
  userId: string;
  businessDate: string;
  evaluatedAt: Date | null;
  facts: DayFacts;
}

export interface DashboardInput {
  kind: DashboardPeriodKind;
  /** The period's first and last day, and the last day counted (until <= to). */
  from: string;
  to: string;
  until: string;
  /** 'yyyy-MM-dd', 'yyyy-MM' or 'yyyy-yyyy': the period as the page names it. */
  key: string;
  /** Chart 1 and 5: one bucket per day ('yyyy-MM-dd') or per month ('yyyy-MM'). */
  series: { bucket: SeriesBucket; keys: string[] };
  /** Span of the Avg Hours Worked KPI. */
  hoursSpan: DashboardSpan;
  /** Span of chart 4 (avg hours and late arrivals per department). */
  scatterSpan: DashboardSpan;
  /** Every stored day needed above, already narrowed to the reader's scope and filters. */
  days: DashboardDay[];
  departmentOf: (userId: string) => DepartmentRef;
  /** One entry per open fix request, and per missing punch-out still to check. */
  fixRequests: Array<{ userId: string }>;
  forgotPunchOut: Array<{ userId: string }>;
  /** 'HH:mm' in company time. */
  clock: (at: Date) => string;
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
const count = <T>(items: T[], test: (item: T) => boolean) => items.reduce((n, item) => (test(item) ? n + 1 : n), 0);
const byDepartmentName = (a: DepartmentRef, b: DepartmentRef) =>
  (a.name ?? '￿').localeCompare(b.name ?? '￿', 'en', { sensitivity: 'base' });
const within = (span: DashboardSpan) => (d: DashboardDay) => d.businessDate >= span.from && d.businessDate <= span.to;
const closed = (d: DashboardDay) => d.facts.in && d.facts.workedMinutes != null;

function average(minutes: number[]): number | null {
  return minutes.length ? Math.round(sum(minutes) / minutes.length) : null;
}

function groupByDepartment<T>(items: T[], userIdOf: (item: T) => string, departmentOf: (userId: string) => DepartmentRef) {
  const groups = new Map<string, { ref: DepartmentRef; items: T[] }>();
  for (const item of items) {
    const ref = departmentOf(userIdOf(item));
    const key = ref.id ?? '';
    const group = groups.get(key) ?? { ref, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function buildAttendanceDashboard(input: DashboardInput): Omit<AttendanceDashboardData, 'filters'> {
  const expected = input.days.filter((d) => d.facts.expected);
  const isToday = input.kind === 'today';
  const inPeriod = expected.filter(within({ from: input.from, to: input.until }));
  const onUntil = expected.filter((d) => d.businessDate === input.until);
  const kpiRows = isToday ? onUntil : inPeriod;
  const hasRows = kpiRows.length > 0;

  // ── KPIs ──────────────────────────────────────────────────────────────
  const present = hasRows ? { value: count(kpiRows, (d) => d.facts.in), of: kpiRows.length } : { value: null, of: null };
  const late = hasRows ? count(kpiRows, (d) => d.facts.late) : null;
  const onLeave = hasRows ? sum(kpiRows.map((d) => d.facts.leaveDays)) : null;
  // Today: nobody has heard from them. Longer periods: settled past days only.
  const absent = hasRows ? count(kpiRows, (d) => (isToday ? d.facts.noWord : d.facts.missed)) : null;
  const hoursDays = input.days.filter(within(input.hoursSpan)).filter(closed);
  const pendingTotal = input.fixRequests.length + input.forgotPunchOut.length;

  // ── Chart 1 and 5: by day or by month ─────────────────────────────────
  const rowsOfBucket = (key: string) =>
    input.series.bucket === 'day' ? expected.filter((d) => d.businessDate === key) : expected.filter((d) => d.businessDate.startsWith(key));
  const reached = (key: string) => (input.series.bucket === 'day' ? key <= input.until : `${key}-01` <= input.until);
  const byDayRows = input.series.keys.map((key) => {
    const rows = rowsOfBucket(key);
    if (!reached(key) || rows.length === 0) return { key, present: null, leave: null, absent: null };
    return {
      key,
      present: count(rows, (d) => d.facts.in),
      leave: sum(rows.map((d) => d.facts.leaveDays)),
      // Same as the older pages: a day counts "no word", a month counts settled missed days.
      absent: count(rows, (d) => (input.series.bucket === 'day' ? d.facts.noWord : d.facts.missed)),
    };
  });
  const lateTrendRows = input.series.keys.map((key) => {
    const rows = rowsOfBucket(key);
    return { key, late: reached(key) && rows.length ? count(rows, (d) => d.facts.late) : null };
  });

  // ── Chart 2: status on the last counted day ───────────────────────────
  const status = onUntil.length
    ? {
        in: count(onUntil, (d) => d.facts.state === 'IN'),
        inLate: count(onUntil, (d) => d.facts.state === 'IN_LATE'),
        leave: count(onUntil, (d) => d.facts.state === 'LEAVE'),
        notIn: count(onUntil, (d) => d.facts.state === 'NOT_IN'),
        toCheck: count(onUntil, (d) => d.facts.state === 'TO_CHECK'),
        expected: onUntil.length,
      }
    : null;

  // ── Chart 3: present vs expected by department (same rows as the KPIs) ─
  const presentVsExpected = groupByDepartment(kpiRows, (d) => d.userId, input.departmentOf)
    .map(({ ref, items }) => ({ ...ref, present: count(items, (d) => d.facts.in), expected: items.length }))
    .sort(byDepartmentName);

  // ── Chart 4: avg hours vs late arrivals by department ─────────────────
  const scatterRows = expected.filter(within(input.scatterSpan));
  const hoursVsLate = groupByDepartment(scatterRows, (d) => d.userId, input.departmentOf)
    .map(({ ref, items }) => ({
      ...ref,
      avgMinutes: average(items.filter(closed).map((d) => d.facts.workedMinutes as number)),
      late: count(items, (d) => d.facts.late),
      people: new Set(items.map((d) => d.userId)).size,
    }))
    .sort(byDepartmentName);

  // ── Chart 6: pending approvals by department ──────────────────────────
  const pending = [
    ...input.fixRequests.map((r) => ({ userId: r.userId, fix: 1, forgot: 0 })),
    ...input.forgotPunchOut.map((r) => ({ userId: r.userId, fix: 0, forgot: 1 })),
  ];
  const pendingByDepartment = groupByDepartment(pending, (p) => p.userId, input.departmentOf)
    .map(({ ref, items }) => ({ ...ref, fixRequests: sum(items.map((p) => p.fix)), forgotPunchOut: sum(items.map((p) => p.forgot)) }))
    .sort((a, b) => b.fixRequests + b.forgotPunchOut - (a.fixRequests + a.forgotPunchOut) || byDepartmentName(a, b));

  const evaluated = onUntil.map((d) => d.evaluatedAt?.getTime() ?? 0).filter(Boolean);

  return {
    period: { kind: input.kind, from: input.from, to: input.to, until: input.until, key: input.key },
    asOf: evaluated.length ? input.clock(new Date(Math.max(...evaluated))) : null,
    kpis: {
      present,
      late,
      onLeave,
      absent,
      pendingApprovals: { value: pendingTotal, fixRequests: input.fixRequests.length, forgotPunchOut: input.forgotPunchOut.length },
      avgHours: { minutes: average(hoursDays.map((d) => d.facts.workedMinutes as number)), days: hoursDays.length, span: input.hoursSpan },
    },
    charts: {
      byDay: { bucket: input.series.bucket, rows: byDayRows },
      todayByStatus: { date: input.until, status },
      presentVsExpected,
      hoursVsLate: { span: input.scatterSpan, rows: hoursVsLate },
      lateTrend: { bucket: input.series.bucket, rows: lateTrendRows },
      pendingByDepartment,
    },
    flags: attendanceFlags({
      present,
      late,
      absent,
      pendingApprovals: pendingTotal,
      departments: presentVsExpected,
      pendingByDepartment,
    }),
  };
}

/** The Today period: the KPIs are that day; Avg Hours Worked is the day before (today is still open). */
export function todayHoursSpan(date: string): DashboardSpan {
  const yesterday = addDays(date, -1);
  return { from: yesterday, to: yesterday };
}
