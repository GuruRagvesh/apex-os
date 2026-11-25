/**
 * Response shapes of the attendance insights endpoints.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No scores or rankings of people.
 *  - Any percentage a page shows is sent by the server (percentOf), never worked out in the page.
 *  - Person lists are sorted A to Z by name.
 */
import type { AttendanceChartKey, AttendanceKpiKey } from './attendance.definitions';

export type ProcessingModeName = 'DISABLED' | 'SHADOW' | 'OFFICIAL' | 'CONFIGURATION_ERROR';

export interface ProcessingInfo {
  mode: ProcessingModeName;
  /** True only when stored attendance is the official record (mode OFFICIAL). */
  official: boolean;
}

export interface Audience {
  kind: 'SELF' | 'TEAM' | 'COMPANY';
  /** Admin top-bar department, when set. */
  departmentId: string | null;
  /** Team views come from today's reporting line: people who have left are not in them. */
  currentReportsOnly: boolean;
}

/**
 * Wrapper every data endpoint returns. `data` is always sent: day records are
 * read in every processing mode; `processing.official` says whether they are
 * the official record.
 */
export interface InsightsEnvelope<T> {
  processing: ProcessingInfo;
  audience: Audience;
  generatedAt: string;
  data: T;
}

export interface OfCount {
  value: number | null;
  of: number | null;
}

export interface DepartmentRef {
  id: string | null;
  name: string | null;
}

// ── Night Blue dashboard (GET /insights/attendance/dashboard) ─────────────
//
// Percentages are allowed on this dashboard (owner decision, Night Blue
// spec). The server sends each one (percentOf); the page only prints it.

export type DashboardPeriodKind = 'today' | 'week' | 'month' | 'year';
export type SeriesBucket = 'day' | 'month';

export interface DashboardSpan {
  from: string;
  to: string;
}

/** Expected person-days in a span, and how many of them have a stored day record. */
export interface Coverage {
  recorded: number;
  expected: number;
}

export interface AttendanceDashboardData {
  period: {
    kind: DashboardPeriodKind;
    /** First and last day of the period. */
    from: string;
    to: string;
    /** Last day counted: the period end, or company today when the period is still running. */
    until: string;
    /** 'yyyy-MM' for month, 'yyyy-yyyy' for year, 'yyyy-MM-dd' otherwise. */
    key: string;
  };
  /** Newest evaluation time of the day records on `until`, 'HH:mm' company time. */
  asOf: string | null;
  /**
   * "N of M days have a record" for each part of the page: of the expected
   * person-days in that part's span, how many have a stored day record (the
   * rest are "not evaluated", as on the attendance console, never absent).
   * Shown next to every rate and percentage. Null when the company calendar
   * could not be read.
   */
  coverage: {
    kpis: Coverage | null;
    avgHours: Coverage | null;
    series: Coverage | null;
    scatter: Coverage | null;
    lastDay: Coverage | null;
  };
  kpis: {
    /**
     * People on the Today period; person-days on longer periods. `of` counts
     * stored expected days plus `noResultDays` (past working days with no
     * record, null when the company calendar could not be read). `percent`
     * is percentOf(value, of).
     */
    /**
     * `value` includes `workedOff` (days off worked, counted as present by the
     * monthly report); `of` and `percent` are working days only. `workedOff`
     * is null when the company calendar could not be read.
     */
    present: OfCount & { percent: number | null; noResultDays: number | null; workedOff: number | null };
    /** Settled half days (the report's Half Days). */
    halfDays: number | null;
    /** Stored days still under review; with `present.noResultDays` they make the report's Unresolved Days. */
    toReview: number | null;
    late: number | null;
    /** percentOf(late, present.value): the share the Late flag rule uses. */
    latePercent: number | null;
    onLeave: number | null;
    absent: number | null;
    pendingApprovals: { value: number | null; fixRequests: number; forgotPunchOut: number };
    /** Average worked minutes per closed day over `span`, and how many closed days it averages. */
    avgHours: { minutes: number | null; days: number; span: DashboardSpan };
  };
  charts: {
    byDay: { bucket: SeriesBucket; rows: Array<{ key: string; present: number | null; leave: number | null; absent: number | null; notEvaluated: number | null }> };
    todayByStatus: { date: string; status: { in: number; inLate: number; leave: number; halfDay: number; notIn: number; toCheck: number; notEvaluated: number; expected: number } | null };
    presentVsExpected: Array<DepartmentRef & { present: number; expected: number }>;
    hoursVsLate: { span: DashboardSpan; rows: Array<DepartmentRef & { avgMinutes: number | null; late: number; people: number }> };
    lateTrend: { bucket: SeriesBucket; rows: Array<{ key: string; late: number | null }> };
    pendingByDepartment: Array<DepartmentRef & { fixRequests: number; forgotPunchOut: number }>;
  };
  /** "Needs attention", decided on the server from ATTENDANCE_FLAG_RULES. */
  flags: Record<AttendanceKpiKey | AttendanceChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** Choices for the Department and Person filters: the reader's whole scope, active people only. */
    departments: DepartmentRef[];
    /** True when someone in that scope has no department: the page then offers "No department" (NO_DEPARTMENT_FILTER). */
    noDepartment: boolean;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export type DashboardKeyName =
  | 'attendance' | 'leave' | 'workday' | 'tickets' | 'projects'
  | 'people' | 'assets' | 'sales' | 'company' | 'dataHealth';

/** GET /insights/access: what this reader's role may open (no switches: the dashboards are always on). */
export interface InsightsAccess {
  /** Whose numbers this user sees on team-level pages. */
  audience: 'SELF' | 'TEAM' | 'COMPANY';
  /** True when this user's role may open the dashboard (the server answers 403 otherwise). */
  dashboards: Record<DashboardKeyName, boolean>;
}
