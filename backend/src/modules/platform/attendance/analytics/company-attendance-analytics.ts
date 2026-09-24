/**
 * Company Attendance Analytics: the arithmetic, with every denominator named.
 *
 * Pure. No Prisma, no clock, no Nest -- every input is handed in, so the whole
 * of it is exercised from the unit suite and none of it can quietly read a
 * different source than the service does.
 *
 * THIS MODULE AGGREGATES STORED OUTCOMES. It never classifies a day. Whether a
 * day was PRESENT, LATE or ABSENT was decided by the evaluator against the
 * policy in force ON THAT DAY and written to DailyAttendance; everything here
 * counts those decisions. That is what makes a finalized month safe to report:
 * there is no second opinion to drift.
 *
 * THE DENOMINATOR IS THE WHOLE PROBLEM. Four different populations appear
 * below and they are deliberately never interchangeable:
 *
 *   workingDates      every scheduled working day in the requested range
 *   elapsedDates      those that have actually happened (never the future)
 *   eligibleDates     elapsed working days this PERSON could have attended --
 *                     inside their employment window, minus approved leave
 *   arrivalDates      eligible days where an arrival was actually recorded
 *
 * Attendance % is measured against eligibleDates. On-Time % is measured against
 * arrivalDates, because a day nobody arrived on cannot be classified early or
 * late. Comparing the two as though they shared a population is the mistake
 * this comment exists to prevent.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Inputs
// ─────────────────────────────────────────────────────────────────────────────

/** One stored DailyAttendance row, flattened. Nothing here is recomputed. */
export interface AnalyticsDayRow {
  userId: string;
  businessDate: string;
  status: string;
  evaluationState: string;
  punchInAt: string | null;
  punchOutAt: string | null;
  workedMinutes: number;
  breakMinutes: number;
  /** Minutes past THIS employee's own shift start plus grace. 0 when on time. */
  lateMinutes: number;
  leaveDeducted: number;
  lwpDeducted: number;
  exceptionFlags: string[];
  locked: boolean;
  /** An approved correction rewrote this official fact. */
  regularized: boolean;
}

export interface AnalyticsEmployee {
  id: string;
  name: string;
  employeeId: string | null;
  departmentId: string | null;
  departmentName: string | null;
  /** Whatever the employee record names as their manager or team lead. */
  managerLabel: string | null;
  category: string | null;
  shiftId: string | null;
  /** yyyy-MM-dd. Null is a master-data gap, never "employed since always". */
  joiningDate: string | null;
  lastWorkingDate: string | null;
  /** From the attendance profile. False means attendance does not apply. */
  attendanceRequired: boolean;
}

/**
 * The statuses that mean the person attended.
 *
 * LATE and LATE_EXEMPTED are attendance. A late arrival is a lateness problem,
 * not an absence, and counting it as one charges the same day twice. This
 * matches the payroll register's own PRESENT_STATUSES exactly -- the two must
 * agree or Finance and HR are reading different companies.
 */
export const ATTENDED_STATUSES = new Set(['PRESENT', 'LATE', 'LATE_EXEMPTED']);

/** Days the company did not expect work. Never in any attendance denominator. */
export const NON_WORKING_STATUSES = new Set(['WEEKLY_OFF', 'HOLIDAY']);

/** Stored flags that mean presence fell short of what the day required. */
export const SHORTFALL_FLAG = 'INSUFFICIENT_PRESENCE_SPAN';
/** Workday's own measure falling short. A DIFFERENT question; never merged. */
export const EFFECTIVE_WORK_SHORTFALL_FLAG = 'INSUFFICIENT_EFFECTIVE_WORK';

// ─────────────────────────────────────────────────────────────────────────────
// Eligibility
// ─────────────────────────────────────────────────────────────────────────────

export interface Eligibility {
  /** Working dates this person could have attended. */
  dates: string[];
  /** Their employment window could not be established. */
  employmentUnresolved: boolean;
  /** Attendance does not apply to them at all (exempt category). */
  notApplicable: boolean;
}

/**
 * Which of the range's working days this person could actually have attended.
 *
 * BEFORE JOINING AND AFTER LEAVING ARE NOT ABSENCES. A joiner halfway through
 * the month did not miss the first half; a leaver did not miss the rest of the
 * year. Counting either is the single most defamatory thing an attendance
 * report can do, and it happens by default unless the window is applied.
 *
 * A MISSING JOINING DATE IS NOT "EMPLOYED SINCE ALWAYS". It is a master-data
 * gap: the person is excluded from rate populations and reported in data
 * quality instead, because the alternative is inventing a denominator and
 * publishing a percentage measured against it.
 */
export function eligibility(
  employee: AnalyticsEmployee,
  elapsedWorkingDates: string[],
): Eligibility {
  if (!employee.attendanceRequired) {
    return { dates: [], employmentUnresolved: false, notApplicable: true };
  }
  if (!employee.joiningDate) {
    return { dates: [], employmentUnresolved: true, notApplicable: false };
  }
  const from = employee.joiningDate;
  const to = employee.lastWorkingDate;
  return {
    dates: elapsedWorkingDates.filter((d) => d >= from && (to === null || d <= to)),
    employmentUnresolved: false,
    notApplicable: false,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Rates
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A percentage, or null when there is nothing to measure.
 *
 * NULL IS NOT ZERO. An employee with no eligible days has not scored 0% --
 * there is no score. Rendering that as zero puts a red bar against somebody
 * who joined yesterday, and rendering it as 100% is worse.
 */
export function rate(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator <= 0) return null;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

// ─────────────────────────────────────────────────────────────────────────────
// One employee
// ─────────────────────────────────────────────────────────────────────────────

export interface EmployeeAnalytics {
  userId: string;
  name: string;
  employeeId: string | null;
  departmentId: string | null;
  departmentName: string | null;
  managerLabel: string | null;
  category: string | null;

  /** Elapsed working days inside this person's employment window. */
  eligibleDays: number;
  /** eligibleDays minus approved full-day leave -- the attendance denominator. */
  attendanceDenominator: number;

  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  lateExemptedDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  lwpDays: number;
  shortfallDays: number;
  needsReviewDays: number;
  noRecordDays: number;

  missingPunchInDays: number;
  missingPunchOutDays: number;
  regularizedDays: number;

  /** leaveDeducted / lwpDeducted as the evaluator recorded them. */
  leaveUnits: number;
  lwpUnits: number;

  attendancePercent: number | null;
  onTimePercent: number | null;
  requiredHoursCompletionPercent: number | null;

  averagePunchInMinutes: number | null;
  averagePunchOutMinutes: number | null;
  averageOfficePresenceMinutes: number | null;
  averageEffectiveWorkMinutes: number | null;

  employmentUnresolved: boolean;
  notApplicable: boolean;
}

/**
 * Attendance presence in minutes: punch out minus punch in.
 *
 * Breaks are NOT subtracted. Effective work is a separate stored figure and is
 * reported in its own column; substituting one for the other is the invariant
 * every Attendance surface in this codebase is built to protect.
 */
export function presenceMinutes(day: AnalyticsDayRow): number | null {
  if (!day.punchInAt || !day.punchOutAt) return null;
  const ms = new Date(day.punchOutAt).getTime() - new Date(day.punchInAt).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.round(ms / 60_000));
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

export function employeeAnalytics(
  employee: AnalyticsEmployee,
  allDays: AnalyticsDayRow[],
  elapsedWorkingDates: string[],
  minutesOfDay: (iso: string) => number,
): EmployeeAnalytics {
  const elig = eligibility(employee, elapsedWorkingDates);
  const eligibleSet = new Set(elig.dates);

  // ONLY ELIGIBLE DAYS ARE COUNTED. A stored row outside the employment window
  // or on a non-working day is not evidence about this range's attendance, and
  // a single stray row would otherwise move a percentage.
  const days = allDays.filter((d) => eligibleSet.has(d.businessDate));
  const byStatus = (s: string) => days.filter((d) => d.status === s).length;

  const presentDays = days.filter((d) => ATTENDED_STATUSES.has(d.status)).length;
  const halfDays = byStatus('HALF_DAY');
  const leaveDays = byStatus('LEAVE');

  // Approved full-day leave leaves the denominator: somebody on sanctioned
  // leave has not failed to attend. LWP deliberately STAYS -- unpaid leave is
  // an absence from work, and removing it would flatter the figure.
  const attendanceDenominator = Math.max(0, eligibleSet.size - leaveDays);

  // Arrival can only be classified where an arrival was recorded. Half days
  // and late days both belong here; a day with no punch in does not, and
  // putting it in would count a missing punch as a late arrival.
  const arrivals = days.filter((d) => d.punchInAt !== null);
  const onTimeDays = arrivals.filter((d) => d.lateMinutes === 0).length;
  const lateDays = arrivals.filter((d) => d.lateMinutes > 0).length;

  const withBothPunches = days.filter((d) => d.punchInAt && d.punchOutAt);
  const presences = withBothPunches
    .map((d) => presenceMinutes(d))
    .filter((m): m is number => m !== null);

  const shortfallDays = days.filter((d) => d.exceptionFlags.includes(SHORTFALL_FLAG)).length;
  // Measured over days that were actually attended: a day nobody worked has
  // not failed to reach the required hours, it simply had none to reach.
  const attendedForHours = days.filter(
    (d) => ATTENDED_STATUSES.has(d.status) || d.status === 'HALF_DAY',
  ).length;

  return {
    userId: employee.id,
    name: employee.name,
    employeeId: employee.employeeId,
    departmentId: employee.departmentId,
    departmentName: employee.departmentName,
    managerLabel: employee.managerLabel,
    category: employee.category,

    eligibleDays: eligibleSet.size,
    attendanceDenominator,

    presentDays,
    onTimeDays,
    lateDays,
    lateExemptedDays: byStatus('LATE_EXEMPTED'),
    halfDays,
    absentDays: byStatus('ABSENT'),
    leaveDays,
    lwpDays: byStatus('LWP'),
    shortfallDays,
    needsReviewDays: days.filter((d) => d.evaluationState === 'NEEDS_REVIEW').length,
    // An eligible day with no stored row at all. NOT an absence: nobody has
    // looked at it yet, which is a different fact from not turning up.
    noRecordDays: Math.max(0, eligibleSet.size - days.length),

    missingPunchInDays: days.filter((d) => d.punchInAt === null && !NON_WORKING_STATUSES.has(d.status)).length,
    missingPunchOutDays: days.filter((d) => d.punchInAt !== null && d.punchOutAt === null).length,
    regularizedDays: days.filter((d) => d.regularized).length,

    leaveUnits: round2(days.reduce((n, d) => n + d.leaveDeducted, 0)),
    lwpUnits: round2(days.reduce((n, d) => n + d.lwpDeducted, 0)),

    // Half a day attended is half a day of credit, matching the register.
    attendancePercent: rate(presentDays + halfDays * 0.5, attendanceDenominator),
    onTimePercent: rate(onTimeDays, arrivals.length),
    requiredHoursCompletionPercent: rate(attendedForHours - shortfallDays, attendedForHours),

    averagePunchInMinutes: mean(arrivals.map((d) => minutesOfDay(d.punchInAt as string))),
    averagePunchOutMinutes: mean(
      withBothPunches.map((d) => minutesOfDay(d.punchOutAt as string)),
    ),
    averageOfficePresenceMinutes: mean(presences),
    averageEffectiveWorkMinutes: mean(withBothPunches.map((d) => d.workedMinutes)),

    employmentUnresolved: elig.employmentUnresolved,
    notApplicable: elig.notApplicable,
  };
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

// ─────────────────────────────────────────────────────────────────────────────
// Rolling employees up
// ─────────────────────────────────────────────────────────────────────────────

export interface AttendanceSummary {
  employees: number;
  /** Employees excluded from every rate, and why. */
  employeesNotApplicable: number;
  employeesEmploymentUnresolved: number;

  eligibleEmployeeDays: number;
  attendanceDenominator: number;

  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  lwpDays: number;
  shortfallDays: number;
  needsReviewDays: number;
  noRecordDays: number;
  missingPunchInDays: number;
  missingPunchOutDays: number;

  leaveUnits: number;
  lwpUnits: number;

  attendancePercent: number | null;
  onTimePercent: number | null;
  latePercent: number | null;
  requiredHoursCompletionPercent: number | null;
  halfDayPercent: number | null;
}

/**
 * The company (or team) figures.
 *
 * SUMMED FROM EMPLOYEE-DAYS, NOT AVERAGED FROM PERCENTAGES. Averaging each
 * person's percentage gives everybody equal weight regardless of how many days
 * they were eligible for, so one employee who joined on the 28th can move the
 * company figure as much as somebody who worked the whole month. Every rate
 * below is therefore recomputed from the underlying day counts.
 */
export function summarise(rows: EmployeeAnalytics[]): AttendanceSummary {
  // AN HONEST EQUIVALENT, STATED RATHER THAN CHASED. Removing this filter
  // passes the suite today, because an exempt or unresolved employee has an
  // empty eligible set and therefore contributes zero to every sum. The filter
  // is kept because that equivalence is a property of the CURRENT shape of
  // employeeAnalytics, not of this function: the day those rows carry any
  // non-zero count, summing them would put an exempt employee's days into a
  // company attendance rate. Mutation testing correctly reports this as
  // unkillable; writing a contrived test to kill it would test the fixture.
  const counted = rows.filter((r) => !r.notApplicable && !r.employmentUnresolved);
  const sum = (pick: (r: EmployeeAnalytics) => number) =>
    counted.reduce((n, r) => n + pick(r), 0);

  const presentDays = sum((r) => r.presentDays);
  const halfDays = sum((r) => r.halfDays);
  const onTimeDays = sum((r) => r.onTimeDays);
  const lateDays = sum((r) => r.lateDays);
  const arrivals = onTimeDays + lateDays;
  const shortfallDays = sum((r) => r.shortfallDays);
  const attendanceDenominator = sum((r) => r.attendanceDenominator);
  const attendedForHours = presentDays + halfDays;

  return {
    employees: rows.length,
    employeesNotApplicable: rows.filter((r) => r.notApplicable).length,
    employeesEmploymentUnresolved: rows.filter((r) => r.employmentUnresolved).length,

    eligibleEmployeeDays: sum((r) => r.eligibleDays),
    attendanceDenominator,

    presentDays,
    onTimeDays,
    lateDays,
    halfDays,
    absentDays: sum((r) => r.absentDays),
    leaveDays: sum((r) => r.leaveDays),
    lwpDays: sum((r) => r.lwpDays),
    shortfallDays,
    needsReviewDays: sum((r) => r.needsReviewDays),
    noRecordDays: sum((r) => r.noRecordDays),
    missingPunchInDays: sum((r) => r.missingPunchInDays),
    missingPunchOutDays: sum((r) => r.missingPunchOutDays),

    leaveUnits: round2(sum((r) => r.leaveUnits)),
    lwpUnits: round2(sum((r) => r.lwpUnits)),

    attendancePercent: rate(presentDays + halfDays * 0.5, attendanceDenominator),
    onTimePercent: rate(onTimeDays, arrivals),
    latePercent: rate(lateDays, arrivals),
    requiredHoursCompletionPercent: rate(attendedForHours - shortfallDays, attendedForHours),
    halfDayPercent: rate(halfDays, attendanceDenominator),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Time metrics
// ─────────────────────────────────────────────────────────────────────────────

export interface TimeMetrics {
  averagePunchInMinutes: number | null;
  medianPunchInMinutes: number | null;
  averagePunchOutMinutes: number | null;
  medianPunchOutMinutes: number | null;
  averageOfficePresenceMinutes: number | null;
  averageEffectiveWorkMinutes: number | null;
  averageBreakMinutes: number | null;
  /** Employee-days both punches were recorded on. */
  sampleSize: number;
}

/**
 * Arrival, departure and duration averages.
 *
 * MEASURED ONLY ON DAYS WITH BOTH PUNCHES. A half-punched day has no presence
 * to average; including it as a zero drags the company figure down by an amount
 * that looks like a real decline in hours worked.
 *
 * Office presence and effective work are computed from different fields and
 * reported as different numbers. Break is reported beside them and subtracted
 * from neither.
 */
export function timeMetrics(
  days: AnalyticsDayRow[],
  minutesOfDay: (iso: string) => number,
): TimeMetrics {
  const complete = days.filter((d) => d.punchInAt && d.punchOutAt);
  const ins = complete.map((d) => minutesOfDay(d.punchInAt as string));
  const outs = complete.map((d) => minutesOfDay(d.punchOutAt as string));
  const presences = complete
    .map((d) => presenceMinutes(d))
    .filter((m): m is number => m !== null);

  return {
    averagePunchInMinutes: mean(ins),
    medianPunchInMinutes: median(ins),
    averagePunchOutMinutes: mean(outs),
    medianPunchOutMinutes: median(outs),
    averageOfficePresenceMinutes: mean(presences),
    averageEffectiveWorkMinutes: mean(complete.map((d) => d.workedMinutes)),
    averageBreakMinutes: mean(complete.map((d) => d.breakMinutes)),
    sampleSize: complete.length,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Trend
// ─────────────────────────────────────────────────────────────────────────────

export interface TrendPoint {
  bucket: string;
  eligibleEmployeeDays: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  shortfallDays: number;
  missingPunchDays: number;
  attendancePercent: number | null;
  onTimePercent: number | null;
}

export type TrendGranularity = 'day' | 'week' | 'month';

/** ISO-ish week bucket: the Monday of the date's week, as yyyy-MM-dd. */
export function weekBucket(businessDate: string): string {
  const at = new Date(`${businessDate}T00:00:00.000Z`);
  const dow = (at.getUTCDay() + 6) % 7; // Monday = 0
  at.setUTCDate(at.getUTCDate() - dow);
  return at.toISOString().slice(0, 10);
}

export function bucketOf(businessDate: string, granularity: TrendGranularity): string {
  if (granularity === 'month') return businessDate.slice(0, 7);
  if (granularity === 'week') return weekBucket(businessDate);
  return businessDate;
}

/**
 * Attendance over time.
 *
 * The denominator moves with the bucket: each point measures that bucket's own
 * eligible employee-days, so a week containing a holiday does not read as a
 * slump. Buckets with no eligible days report null rather than zero.
 */
export function trend(
  days: AnalyticsDayRow[],
  eligibleDatesByUser: Map<string, Set<string>>,
  granularity: TrendGranularity,
): TrendPoint[] {
  const buckets = new Map<string, TrendPoint>();

  const ensure = (key: string): TrendPoint => {
    let point = buckets.get(key);
    if (!point) {
      point = {
        bucket: key, eligibleEmployeeDays: 0, presentDays: 0, onTimeDays: 0,
        lateDays: 0, shortfallDays: 0, missingPunchDays: 0,
        attendancePercent: null, onTimePercent: null,
      };
      buckets.set(key, point);
    }
    return point;
  };

  // The denominator comes from the eligible DATES, not from the rows that
  // happen to exist -- otherwise a day nobody has evaluated silently leaves
  // both sides of the fraction and the percentage looks healthy.
  for (const [, dates] of eligibleDatesByUser) {
    for (const date of dates) ensure(bucketOf(date, granularity)).eligibleEmployeeDays += 1;
  }

  for (const day of days) {
    const eligible = eligibleDatesByUser.get(day.userId);
    if (!eligible || !eligible.has(day.businessDate)) continue;
    const point = ensure(bucketOf(day.businessDate, granularity));
    if (ATTENDED_STATUSES.has(day.status)) point.presentDays += 1;
    if (day.punchInAt !== null) {
      if (day.lateMinutes > 0) point.lateDays += 1;
      else point.onTimeDays += 1;
    } else if (!NON_WORKING_STATUSES.has(day.status)) {
      point.missingPunchDays += 1;
    }
    if (day.exceptionFlags.includes(SHORTFALL_FLAG)) point.shortfallDays += 1;
  }

  return [...buckets.values()]
    .map((point) => ({
      ...point,
      attendancePercent: rate(point.presentDays, point.eligibleEmployeeDays),
      onTimePercent: rate(point.onTimeDays, point.onTimeDays + point.lateDays),
    }))
    .sort((a, b) => a.bucket.localeCompare(b.bucket));
}

// ─────────────────────────────────────────────────────────────────────────────
// Department comparison
// ─────────────────────────────────────────────────────────────────────────────

export interface DepartmentBreakdown extends AttendanceSummary {
  departmentId: string | null;
  departmentName: string;
}

/**
 * The same figures per department, recomputed from that department's own days.
 *
 * NEUTRAL, AND NOT RANKED. Returned in name order, not score order: a league
 * table implies a judgement nobody has asked this data to make, and department
 * sizes here differ by an order of magnitude.
 */
export function departmentBreakdown(rows: EmployeeAnalytics[]): DepartmentBreakdown[] {
  const groups = new Map<string, EmployeeAnalytics[]>();
  for (const row of rows) {
    const key = row.departmentId ?? '';
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([departmentId, group]) => ({
      departmentId: departmentId === '' ? null : departmentId,
      departmentName: group[0].departmentName ?? 'No department',
      ...summarise(group),
    }))
    .sort((a, b) => a.departmentName.localeCompare(b.departmentName));
}

// ─────────────────────────────────────────────────────────────────────────────
// Data quality
// ─────────────────────────────────────────────────────────────────────────────

export interface DataQuality {
  missingPunchIn: number;
  missingPunchOut: number;
  needsReview: number;
  noRecord: number;
  pendingRegularizations: number;
  manualRecoveries: number;
  importedCorrections: number;
  regularizedDays: number;
  employeesMissingJoiningDate: number;
  employeesEmploymentCategoryUnresolved: number;
  /** A stored row disagrees with the business calendar about the day itself. */
  calendarConflicts: number;
  /** The working-day total itself could not be trusted. */
  calendarResolved: boolean;
}

/**
 * What HR needs to fix, rather than what looks good on a chart.
 *
 * Every number here is a count of records somebody can go and act on. A
 * calendar conflict -- a row saying HOLIDAY on a day the calendar calls
 * working -- is reported rather than resolved: picking a winner silently would
 * decide an attendance question this module has no authority over.
 */
export function dataQuality(
  rows: EmployeeAnalytics[],
  days: AnalyticsDayRow[],
  eligibleDatesByUser: Map<string, Set<string>>,
  corrections: {
    pendingRegularizations: number;
    manualRecoveries: number;
    importedCorrections: number;
  },
  calendarResolved: boolean,
): DataQuality {
  let calendarConflicts = 0;
  for (const day of days) {
    const eligible = eligibleDatesByUser.get(day.userId);
    if (!eligible || !eligible.has(day.businessDate)) continue;
    if (NON_WORKING_STATUSES.has(day.status)) calendarConflicts += 1;
  }

  const sum = (pick: (r: EmployeeAnalytics) => number) => rows.reduce((n, r) => n + pick(r), 0);
  return {
    missingPunchIn: sum((r) => r.missingPunchInDays),
    missingPunchOut: sum((r) => r.missingPunchOutDays),
    needsReview: sum((r) => r.needsReviewDays),
    noRecord: sum((r) => r.noRecordDays),
    pendingRegularizations: corrections.pendingRegularizations,
    manualRecoveries: corrections.manualRecoveries,
    importedCorrections: corrections.importedCorrections,
    regularizedDays: sum((r) => r.regularizedDays),
    employeesMissingJoiningDate: rows.filter((r) => r.employmentUnresolved).length,
    employeesEmploymentCategoryUnresolved: rows.filter((r) => r.category === null).length,
    calendarConflicts,
    calendarResolved,
  };
}
