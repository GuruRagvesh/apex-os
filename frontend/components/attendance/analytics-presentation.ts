import type {
  AnalyticsDataQuality,
  AnalyticsEmployeeRow,
  AnalyticsPeriod,
  AnalyticsSummary,
  AnalyticsTimeMetrics,
  AnalyticsTrendPoint,
  CompanyAttendanceAnalytics,
} from './analytics-types';

/**
 * How Company Attendance Analytics presents what the server counted.
 *
 * Pure. Every input is handed in, so the backend suite exercises all of it.
 *
 * NOTHING HERE COMPUTES A KPI. Every percentage on the screen was computed
 * server-side against a named population; this file formats those numbers,
 * labels them, and -- the part that actually matters -- states the denominator
 * beside each one. A rate whose population is unstated invites the reader to
 * supply their own, and the two most natural guesses for "Attendance %" differ
 * by whether approved leave is in it.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Formatting
// ─────────────────────────────────────────────────────────────────────────────

/** Minutes as "9h 02m", matching the employee dashboard and the server. */
export function formatDurationMinutes(totalMinutes: number | null): string {
  if (!Number.isFinite(totalMinutes) || (totalMinutes as number) < 0) return '—';
  const whole = Math.floor(totalMinutes as number);
  const h = Math.floor(whole / 60);
  const m = whole % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Minutes since company midnight as "HH:MM". */
export function formatClockMinutes(minutesOfDay: number | null): string {
  if (minutesOfDay === null || !Number.isFinite(minutesOfDay)) return '—';
  const clamped = Math.max(0, Math.round(minutesOfDay));
  const h = Math.floor(clamped / 60) % 24;
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * A percentage, or a dash.
 *
 * NULL IS NOT ZERO, and this is the one formatting rule with teeth. A team
 * with no eligible days has no attendance rate; printing 0% puts a red figure
 * against people who were not due at work.
 */
export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value}%`;
}

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return String(value);
}

// ─────────────────────────────────────────────────────────────────────────────
// KPI definitions -- shown, not just implied
// ─────────────────────────────────────────────────────────────────────────────

export type KpiTone = 'good' | 'warn' | 'bad' | 'neutral';

export interface Kpi {
  key: string;
  label: string;
  value: string;
  /** The exact population. Rendered under the number, never omitted. */
  denominator: string;
  tone: KpiTone;
}

/**
 * The KPI row, each with its denominator written out.
 *
 * The four rates below are measured against THREE different populations, which
 * is precisely why each one carries its own caption. Attendance % excludes
 * approved leave; On-Time % and Late % are measured over recorded arrivals;
 * required-hours completion is measured over days actually attended. Putting
 * them side by side without saying so would invite the reader to subtract one
 * from another.
 */
export function kpis(summary: AnalyticsSummary): Kpi[] {
  return [
    {
      key: 'attendance',
      label: 'Attendance',
      value: formatPercent(summary.attendancePercent),
      denominator: `${summary.presentDays + summary.halfDays * 0.5} of ${summary.attendanceDenominator} eligible days, approved leave excluded`,
      tone: 'neutral',
    },
    {
      key: 'onTime',
      label: 'On Time',
      value: formatPercent(summary.onTimePercent),
      denominator: `${summary.onTimeDays} of ${summary.onTimeDays + summary.lateDays} recorded arrivals`,
      tone: 'good',
    },
    {
      key: 'late',
      label: 'Late',
      value: formatPercent(summary.latePercent),
      denominator: `${summary.lateDays} of ${summary.onTimeDays + summary.lateDays} recorded arrivals`,
      tone: summary.lateDays > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'requiredHours',
      label: 'Required Hours Met',
      value: formatPercent(summary.requiredHoursCompletionPercent),
      denominator: `${summary.shortfallDays} short of ${summary.presentDays + summary.halfDays} attended days`,
      tone: summary.shortfallDays > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'halfDays',
      label: 'Half Days',
      value: formatCount(summary.halfDays),
      denominator: `${formatPercent(summary.halfDayPercent)} of eligible days`,
      tone: summary.halfDays > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'missingPunch',
      label: 'Missing Punches',
      value: formatCount(summary.missingPunchInDays + summary.missingPunchOutDays),
      denominator: `${summary.missingPunchInDays} in, ${summary.missingPunchOutDays} out`,
      tone: summary.missingPunchInDays + summary.missingPunchOutDays > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'needsReview',
      label: 'Needs Review',
      value: formatCount(summary.needsReviewDays),
      denominator: 'employee-days awaiting a decision — not counted as absence',
      tone: summary.needsReviewDays > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'absent',
      label: 'Absent',
      value: formatCount(summary.absentDays),
      denominator: 'employee-days recorded as absent',
      tone: summary.absentDays > 0 ? 'bad' : 'neutral',
    },
  ];
}

// ─────────────────────────────────────────────────────────────────────────────
// Time metrics
// ─────────────────────────────────────────────────────────────────────────────

export interface MetricRow {
  key: string;
  label: string;
  value: string;
  hint: string | null;
}

/**
 * The hours figures, with presence and effective work kept apart.
 *
 * Office presence is punch out minus punch in and break is NOT deducted from
 * it. Effective work is Workday's own measure and sits in its own row. The two
 * describe different things and a single "hours" figure covering both would be
 * wrong for whichever question was actually being asked.
 */
export function metricRows(metrics: AnalyticsTimeMetrics): MetricRow[] {
  return [
    {
      key: 'presence',
      label: 'Average office presence',
      value: formatDurationMinutes(metrics.averageOfficePresenceMinutes),
      hint: 'punch out minus punch in — breaks are not deducted',
    },
    {
      key: 'work',
      label: 'Average effective work',
      value: formatDurationMinutes(metrics.averageEffectiveWorkMinutes),
      hint: 'Workday’s own measure, reported separately',
    },
    {
      key: 'break',
      label: 'Average break',
      value: formatDurationMinutes(metrics.averageBreakMinutes),
      hint: null,
    },
    {
      key: 'in',
      label: 'Average punch in',
      value: formatClockMinutes(metrics.averagePunchInMinutes),
      hint: `median ${formatClockMinutes(metrics.medianPunchInMinutes)}`,
    },
    {
      key: 'out',
      label: 'Average punch out',
      value: formatClockMinutes(metrics.averagePunchOutMinutes),
      hint: `median ${formatClockMinutes(metrics.medianPunchOutMinutes)}`,
    },
  ];
}

export function sampleNote(metrics: AnalyticsTimeMetrics): string {
  if (metrics.sampleSize === 0) {
    return 'No employee-day in this range has both a punch in and a punch out.';
  }
  return `Averaged over ${metrics.sampleSize} employee-days with both punches. Half-punched days are excluded, not counted as zero.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Period state
// ─────────────────────────────────────────────────────────────────────────────

export interface PeriodBadge {
  month: string;
  label: string;
  tone: 'sealed' | 'open' | 'conflict';
  detail: string;
}

const PERIOD_LABEL: Record<string, string> = {
  OPEN: 'Open',
  REVIEWING: 'Under review',
  FINALIZED: 'Finalized',
  SENT: 'Sent to Finance',
};

/**
 * Whether what is on screen can still change.
 *
 * TWO SIGNALS, REPORTED SEPARATELY. The close row is HR's declaration; the
 * locked flags are what actually happened to the rows. A month declared
 * finalized whose rows are not locked is a real condition somebody needs to
 * see, not one to smooth over by trusting whichever signal is more convenient.
 */
export function periodBadge(period: AnalyticsPeriod): PeriodBadge {
  const label = PERIOD_LABEL[period.status] ?? period.status;
  const declaredClosed = period.status === 'FINALIZED' || period.status === 'SENT';

  if (declaredClosed && period.sealed) {
    return {
      month: period.month,
      label,
      tone: 'sealed',
      detail: 'Closed. These figures are the ones that were finalized and cannot change.',
    };
  }
  if (declaredClosed && !period.sealed) {
    return {
      month: period.month,
      label: `${label} — not sealed`,
      tone: 'conflict',
      detail: `Marked ${label.toLowerCase()}, but ${period.recordedDays - period.lockedDays} of ${period.recordedDays} recorded days are still unlocked. Worth checking before this month is relied on.`,
    };
  }
  return {
    month: period.month,
    label,
    tone: 'open',
    detail: 'Still open. Corrections and evaluations can still change these figures.',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Data quality
// ─────────────────────────────────────────────────────────────────────────────

export interface QualityItem {
  key: string;
  label: string;
  value: number;
  detail: string;
  tone: KpiTone;
}

/**
 * What HR can go and fix, rather than what looks good on a chart.
 *
 * Every entry is a count of records somebody can act on. Zero-valued entries
 * are kept: a zero beside "Missing joining dates" is the check having been
 * done, and a row that vanishes when it is clean reads as a check nobody ran.
 */
export function qualityItems(quality: AnalyticsDataQuality): QualityItem[] {
  return [
    {
      key: 'missingPunchIn', label: 'Missing punch in', value: quality.missingPunchIn,
      detail: 'Eligible days with no arrival recorded.',
      tone: quality.missingPunchIn > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'missingPunchOut', label: 'Missing punch out', value: quality.missingPunchOut,
      detail: 'Presence cannot be measured without both punches.',
      tone: quality.missingPunchOut > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'needsReview', label: 'Needs review', value: quality.needsReview,
      detail: 'Awaiting a manager or HR decision. Not counted as absence.',
      tone: quality.needsReview > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'noRecord', label: 'No record', value: quality.noRecord,
      detail: 'Eligible days with no attendance row at all.',
      tone: quality.noRecord > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'pending', label: 'Pending corrections', value: quality.pendingRegularizations,
      detail: 'Regularizations raised and not yet decided.',
      tone: quality.pendingRegularizations > 0 ? 'warn' : 'neutral',
    },
    {
      key: 'manual', label: 'Manual recoveries', value: quality.manualRecoveries,
      detail: 'Entered by hand when evidence could not be captured.',
      tone: 'neutral',
    },
    {
      key: 'imported', label: 'Imported corrections', value: quality.importedCorrections,
      detail: 'Accepted from a reviewed import batch.',
      tone: 'neutral',
    },
    {
      key: 'joiningDate', label: 'Missing joining dates', value: quality.employeesMissingJoiningDate,
      detail: 'Their attendance cannot be measured at all until HR sets one.',
      tone: quality.employeesMissingJoiningDate > 0 ? 'bad' : 'neutral',
    },
    {
      key: 'category', label: 'Employment category unresolved', value: quality.employeesEmploymentCategoryUnresolved,
      detail: 'No attendance profile covers this period for them.',
      tone: quality.employeesEmploymentCategoryUnresolved > 0 ? 'bad' : 'neutral',
    },
    {
      key: 'calendarConflicts', label: 'Calendar conflicts', value: quality.calendarConflicts,
      detail: 'A stored day says holiday or weekly off where the calendar says working.',
      tone: quality.calendarConflicts > 0 ? 'bad' : 'neutral',
    },
  ];
}

/** Stated when the working-day total itself cannot be trusted. */
export function calendarWarning(quality: AnalyticsDataQuality): string | null {
  if (quality.calendarResolved) return null;
  return 'No weekly-off policy could be resolved for part of this range, so every Sunday counts as a working day and the eligible-day totals below are too high. The figures still render, but they should not be relied on until HR resolves the policy.';
}

// ─────────────────────────────────────────────────────────────────────────────
// Charts
// ─────────────────────────────────────────────────────────────────────────────

export interface ChartPoint {
  bucket: string;
  attendance: number | null;
  onTime: number | null;
  shortfall: number;
  missingPunch: number;
}

/**
 * Trend points ready for the chart.
 *
 * A bucket with no eligible days keeps its null rather than becoming a zero:
 * recharts draws a gap where a value is null and a crash to the floor where it
 * is 0, and the second one reads as a day the company did not turn up.
 */
export function chartPoints(trend: AnalyticsTrendPoint[]): ChartPoint[] {
  return trend.map((point) => ({
    bucket: point.bucket,
    attendance: point.attendancePercent,
    onTime: point.onTimePercent,
    shortfall: point.shortfallDays,
    missingPunch: point.missingPunchDays,
  }));
}

/** A bucket key as a short axis label. */
export function bucketLabel(bucket: string): string {
  if (/^\d{4}-\d{2}$/.test(bucket)) {
    const [y, m] = bucket.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString([], {
      month: 'short', year: 'numeric', timeZone: 'UTC',
    });
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(bucket)) {
    return new Date(`${bucket}T00:00:00.000Z`).toLocaleDateString([], {
      day: 'numeric', month: 'short', timeZone: 'UTC',
    });
  }
  return bucket;
}

// ─────────────────────────────────────────────────────────────────────────────
// Employee table
// ─────────────────────────────────────────────────────────────────────────────

export type EmployeeSortKey =
  | 'name' | 'attendancePercent' | 'onTimePercent' | 'lateDays'
  | 'shortfallDays' | 'needsReviewDays' | 'absentDays' | 'averageOfficePresenceMinutes';

/**
 * Sorts the employee table.
 *
 * A NULL RATE SORTS LAST IN BOTH DIRECTIONS. Someone with no eligible days has
 * no score, and treating null as 0 would put a joiner at the bottom of an
 * ascending sort as though they had the worst attendance in the company.
 */
export function sortEmployees(
  rows: AnalyticsEmployeeRow[],
  key: EmployeeSortKey,
  direction: 'asc' | 'desc',
): AnalyticsEmployeeRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === 'name') return sign * a.name.localeCompare(b.name);
    const left = a[key] as number | null;
    const right = b[key] as number | null;
    if (left === null && right === null) return a.name.localeCompare(b.name);
    if (left === null) return 1;
    if (right === null) return -1;
    if (left === right) return a.name.localeCompare(b.name);
    return sign * (left - right);
  });
}

/** The one-line explanation of why a row carries no rates. */
export function employeeNote(row: AnalyticsEmployeeRow): string | null {
  if (row.notApplicable) return 'Attendance tracking does not apply to this employee.';
  if (row.employmentUnresolved) return 'No joining date on record, so nothing can be measured.';
  if (row.eligibleDays === 0) return 'No eligible working days in this range.';
  return null;
}

/** A short caption naming what the whole screen is measuring. */
export function rangeCaption(data: CompanyAttendanceAnalytics): string {
  const { from, to, elapsedThrough } = data.range;
  const scope = data.scope.restrictedToTeam ? 'your team' : 'the company';
  const clamped = elapsedThrough < to ? ` Counted through ${elapsedThrough}, since later days have not happened yet.` : '';
  return `${from} to ${to}, for ${scope}. ${data.calendar.elapsedWorkingDays} elapsed working days of ${data.calendar.workingDaysInRange} in range.${clamped}`;
}
