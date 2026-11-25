import { addDays } from '../insights-period';
import { percentOf } from '../insights-shared.definitions';
import { attendanceFlags } from './attendance.definitions';
import type { DayFacts } from './attendance-day';
import type {
  AttendanceDashboardData,
  Coverage,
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
  /**
   * Past company working days in [from, until] on which attendance applied to
   * a person in scope and no day record is stored ("days with no result").
   * They are expected days (words table, "Expected"). Null when the company
   * calendar could not be read: then only stored days are counted.
   */
  noResultDays: Array<{ userId: string; businessDate: string }> | null;
  /**
   * Days off worked in the KPI span: a holiday or weekly off on which the
   * person punched in or started work. The monthly report counts them in
   * Present Days ("holiday worked"); they are never expected days, so they add
   * to Present's value but not to its "of" or percentage. Null when the
   * company calendar could not be read.
   */
  workedOffDays: Array<{ userId: string; businessDate: string }> | null;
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
  const noResult = input.noResultDays ?? [];
  const noResultOnUntil = noResult.filter((d) => d.businessDate === input.until);
  const kpiNoResult = isToday ? noResultOnUntil : noResult.filter((d) => d.businessDate >= input.from && d.businessDate <= input.until);
  const inKpiSpan = (d: { businessDate: string }) => (isToday ? d.businessDate === input.until : d.businessDate >= input.from && d.businessDate <= input.until);
  const workedOff = (input.workedOffDays ?? []).filter(inKpiSpan).length;
  const hasRows = kpiRows.length + kpiNoResult.length + workedOff > 0;
  // Coverage: of the expected person-days in a span, how many have a stored
  // record (the rest are "not evaluated", as on the attendance console).
  // Null when the company calendar could not be read (expected days unknown).
  const coverageOf = (span: DashboardSpan): Coverage | null => {
    if (input.noResultDays == null) return null;
    const recorded = expected.filter(within(span)).length;
    const missing = noResult.filter((d) => d.businessDate >= span.from && d.businessDate <= span.to).length;
    return { recorded, expected: recorded + missing };
  };
  const seriesFrom = input.series.bucket === 'day' ? input.series.keys[0] : `${input.series.keys[0]}-01`;

  // ── KPIs ──────────────────────────────────────────────────────────────
  // Present Days as in the monthly report: present working days plus days off
  // worked. The percentage stays on working days (the report's attendance %).
  const presentValue = count(kpiRows, (d) => d.facts.in);
  const presentOf = kpiRows.length + kpiNoResult.length;
  const present = {
    value: hasRows ? presentValue + workedOff : null,
    of: hasRows ? presentOf : null,
    percent: hasRows ? percentOf(presentValue, presentOf) : null,
    noResultDays: input.noResultDays == null ? null : kpiNoResult.length,
    workedOff: input.workedOffDays == null ? null : workedOff,
  };
  const late = hasRows ? count(kpiRows, (d) => d.facts.late) : null;
  // The report's Half Days, and its Unresolved Days less the days with no record (those are noResultDays).
  const halfDays = hasRows ? count(kpiRows, (d) => d.facts.halfDay) : null;
  const toReview = hasRows ? count(kpiRows, (d) => d.facts.toCheck) : null;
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
    const missing = noResult.filter((d) => (input.series.bucket === 'day' ? d.businessDate === key : d.businessDate.startsWith(key))).length;
    if (!reached(key) || rows.length + missing === 0) return { key, present: null, leave: null, absent: null, notEvaluated: null };
    return {
      key,
      notEvaluated: missing,
      present: count(rows, (d) => d.facts.in),
      leave: sum(rows.map((d) => d.facts.leaveDays)),
      // Settled absences, as the report counts them; a day still under review is never absent.
      // Only the Today period's own day shows "no word" (nobody has heard from them yet).
      absent: count(rows, (d) => (isToday && key === input.until ? d.facts.noWord : d.facts.missed)),
    };
  });
  const lateTrendRows = input.series.keys.map((key) => {
    const rows = rowsOfBucket(key);
    return { key, late: reached(key) && rows.length ? count(rows, (d) => d.facts.late) : null };
  });

  // ── Chart 2: status on the last counted day ───────────────────────────
  // A day with no record is "Not evaluated", as on the attendance console (never absent).
  const status = onUntil.length + noResultOnUntil.length
    ? {
        in: count(onUntil, (d) => d.facts.state === 'IN'),
        inLate: count(onUntil, (d) => d.facts.state === 'IN_LATE'),
        leave: count(onUntil, (d) => d.facts.state === 'LEAVE'),
        halfDay: count(onUntil, (d) => d.facts.state === 'HALF_DAY'),
        notIn: count(onUntil, (d) => d.facts.state === 'NOT_IN'),
        toCheck: count(onUntil, (d) => d.facts.state === 'TO_CHECK'),
        notEvaluated: noResultOnUntil.length,
        expected: onUntil.length + noResultOnUntil.length,
      }
    : null;

  // ── Chart 3: present vs expected by department (same days as the KPIs) ─
  const expectedDays = [
    ...kpiRows.map((d) => ({ userId: d.userId, in: d.facts.in })),
    ...kpiNoResult.map((d) => ({ userId: d.userId, in: false })),
  ];
  const presentVsExpected = groupByDepartment(expectedDays, (d) => d.userId, input.departmentOf)
    .map(({ ref, items }) => ({ ...ref, present: count(items, (d) => d.in), expected: items.length }))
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
    coverage: {
      kpis: coverageOf(isToday ? { from: input.until, to: input.until } : { from: input.from, to: input.until }),
      avgHours: coverageOf(input.hoursSpan),
      series: coverageOf({ from: seriesFrom, to: input.until }),
      scatter: coverageOf({ from: input.scatterSpan.from, to: input.scatterSpan.to < input.until ? input.scatterSpan.to : input.until }),
      lastDay: coverageOf({ from: input.until, to: input.until }),
    },
    kpis: {
      present,
      late,
      latePercent: late == null ? null : percentOf(late, presentValue),
      onLeave,
      absent,
      halfDays,
      toReview,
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
      // Flags compare working days with working days: days off worked left out.
      present: { value: hasRows ? presentValue : null, of: present.of },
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
