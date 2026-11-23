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

/** Wrapper every data endpoint returns. `data` is null whenever processing is not OFFICIAL. */
export interface InsightsEnvelope<T> {
  processing: ProcessingInfo;
  audience: Audience;
  generatedAt: string;
  data: T | null;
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
  kpis: {
    /**
     * People on the Today period; person-days on longer periods. `of` counts
     * stored expected days plus `noResultDays` (past working days with no
     * record, null when the company calendar could not be read). `percent`
     * is percentOf(value, of).
     */
    present: OfCount & { percent: number | null; noResultDays: number | null };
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
    byDay: { bucket: SeriesBucket; rows: Array<{ key: string; present: number | null; leave: number | null; absent: number | null }> };
    todayByStatus: { date: string; status: { in: number; inLate: number; leave: number; notIn: number; toCheck: number; expected: number } | null };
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

export interface Availability {
  /** Whose numbers this user sees on team-level pages. */
  audience: 'SELF' | 'TEAM' | 'COMPANY';
  /** True when the dashboard's switch is on AND this user may open it. */
  dashboards: Record<DashboardKeyName, boolean>;
}
