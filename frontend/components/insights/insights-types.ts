/**
 * Response shapes of the insights endpoints, mirrored from the backend
 * (backend/src/modules/platform/insights/attendance/attendance-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - The server sends counts, and every percentage a page shows; pages never work one out.
 *  - Person lists are sorted A to Z by name (by the server).
 */

export type ProcessingModeName = 'DISABLED' | 'SHADOW' | 'OFFICIAL' | 'CONFIGURATION_ERROR';

export interface ProcessingInfo {
  mode: ProcessingModeName;
  official: boolean;
}

export type AudienceKind = 'SELF' | 'TEAM' | 'COMPANY';

export interface Audience {
  kind: AudienceKind;
  departmentId: string | null;
  currentReportsOnly: boolean;
}

export interface InsightsEnvelope<T> {
  processing: ProcessingInfo;
  audience: Audience;
  generatedAt: string;
  /** Always sent: day records are read in every processing mode; `processing.official` says whether they are the official record. */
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

// ── 01 Attendance (Night Blue): GET /insights/attendance/dashboard ───────

export type DashboardPeriodKind = 'today' | 'week' | 'month' | 'year';
export type SeriesBucket = 'day' | 'month';

export interface DashboardSpan {
  from: string;
  to: string;
}

export type AttendanceKpiKey = 'present' | 'late' | 'onLeave' | 'absent' | 'pendingApprovals' | 'avgHours';
export type AttendanceChartKey = 'byDay' | 'todayByStatus' | 'presentVsExpected' | 'hoursVsLate' | 'lateTrend' | 'pendingByDepartment';

/** Expected person-days in a span, and how many have a stored day record (the rest are "not evaluated"). */
export interface Coverage {
  recorded: number;
  expected: number;
}

export interface AttendanceDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  asOf: string | null;
  /** "N of M days have a record" for each part of the page; null when the calendar could not be read. */
  coverage: { kpis: Coverage | null; avgHours: Coverage | null; series: Coverage | null; scatter: Coverage | null; lastDay: Coverage | null };
  kpis: {
    /** `of` includes `noResultDays` (past working days with no record; null when the calendar could not be read). */
    /** `value` includes `workedOff` (days off worked, as in the monthly report); `percent` and `of` are working days only. */
    present: OfCount & { percent: number | null; noResultDays: number | null; workedOff: number | null };
    /** Settled half days (the monthly report's Half Days). */
    halfDays: number | null;
    /** Stored days still under review; with `present.noResultDays` they make the report's Unresolved Days. */
    toReview: number | null;
    late: number | null;
    latePercent: number | null;
    onLeave: number | null;
    absent: number | null;
    pendingApprovals: { value: number | null; fixRequests: number; forgotPunchOut: number };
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
  flags: Record<AttendanceKpiKey | AttendanceChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    departments: DepartmentRef[];
    /** Someone in scope has no department: offer "No department" (NO_DEPARTMENT_FILTER). */
    noDepartment: boolean;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface AttendanceDashboardQuery {
  period?: DashboardPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
  view?: 'me';
}

// ── Access (GET /insights/access) ─────────────────────────────────────────

export type DashboardKeyName =
  | 'attendance' | 'leave' | 'workday' | 'tickets' | 'projects'
  | 'people' | 'assets' | 'sales' | 'company' | 'dataHealth';

/** What the signed-in person's role may open: the Insights tabs. The server enforces it (403). */
export interface InsightsAccess {
  audience: AudienceKind;
  dashboards: Record<DashboardKeyName, boolean>;
}

/** The one "No department" Department-filter value; must match NO_DEPARTMENT_FILTER in insights-shared.definitions.ts. */
export const NO_DEPARTMENT_FILTER = 'none';
