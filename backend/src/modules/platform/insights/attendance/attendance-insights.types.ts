/**
 * Response shapes of the attendance insights endpoints.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores or rankings of people. "X of Y" is two numbers.
 *  - Person lists are sorted A to Z by name.
 *  - The Night Blue dashboard (below) may show percentages; it is still sent counts only.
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

// ── Today ─────────────────────────────────────────────────────────────────

export interface TodayPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  state: 'IN' | 'IN_LATE' | 'LEAVE' | 'NOT_IN' | 'TO_CHECK';
  forgotPunchOut: boolean;
  /** 'HH:mm' company time. */
  cameIn: string | null;
  left: string | null;
  /** Closed days only. */
  workedMinutes: number | null;
}

export interface TodayData {
  date: string;
  /** Last time today's records were evaluated, 'HH:mm' company time; null when none exist yet. */
  asOf: string | null;
  numbers: {
    in: OfCount;
    late: number | null;
    leave: number | null;
    notIn: number | null;
    needOk: number | null;
    workedYesterday: { minutes: number | null; people: number };
  };
  whereNow: { in: number; inLate: number; leave: number; notIn: number; toCheck: number; expected: number } | null;
  arrivals: {
    /** Half-hour buckets, 'HH:mm' start, company time. */
    buckets: Array<{ from: string; count: number }>;
    /** The shift start time when everyone in shares one; null when they differ or none is known. */
    startTime: string | null;
  };
  departments: Array<DepartmentRef & { in: number; expected: number }>;
  week: Array<{ date: string; in: number | null; leave: number | null; notIn: number | null }>;
  people: TodayPerson[];
  waiting: { fixRequests: number; forgotPunchOut: number; outsideOffice: number; noShift: number };
}

// ── Month ─────────────────────────────────────────────────────────────────

export interface MonthPersonRow {
  userId: string;
  name: string;
  department: DepartmentRef;
  daysIn: number;
  /** Working days the person was expected so far (stored working days plus days with no result). */
  expectedDays: number;
  late: number;
  leave: number;
  missed: number;
}

export interface MonthData {
  month: string;
  numbers: {
    workingDaysDone: OfCount;
    usualDay: OfCount;
    late: number | null;
    leave: number | null;
    missed: number | null;
    toCheck: number | null;
  };
  byDay: Array<{ date: string; in: number | null; leave: number | null; notIn: number | null }>;
  lateByWeek: Array<{ week: number; thisMonth: number | null; lastMonth: number | null }>;
  leaveKinds: { paid: number; unpaid: number; unsettled: number; halfDays: number; total: number } | null;
  departments: Array<DepartmentRef & { people: number; daysIn: number; late: number; leave: number; missed: number }>;
  people: MonthPersonRow[];
  close: {
    daysNobodyChecked: number | null;
    daysNeedDecision: number;
    fixRequestsUnanswered: number;
    peopleWithNoJoiningDate: number;
    monthState: 'OPEN' | 'REVIEWING' | 'FINALIZED' | 'SENT';
  };
  calendar: { resolved: boolean; workingDays: number | null };
}

// ── Year ──────────────────────────────────────────────────────────────────

export type MonthState = 'OPEN' | 'REVIEWING' | 'FINALIZED' | 'SENT' | 'NOT_REACHED';

export interface YearData {
  fy: string;
  from: string;
  to: string;
  numbers: {
    monthsClosed: OfCount;
    usualDay: OfCount;
    late: { value: number | null; lastYearSameSpan: number | null; change: number | null };
    paidLeave: number | null;
    unpaidLeave: number | null;
    /** Approved leave whose paid/unpaid split is not settled; in neither number above. */
    unsettledLeave: number | null;
    missed: number | null;
  };
  byMonth: Array<{ month: string; in: number | null; leave: number | null; missed: number | null }>;
  lateByMonth: Array<{ month: string; thisYear: number | null; lastYear: number | null }>;
  leaveByMonth: Array<{ month: string; paid: number | null; unpaid: number | null }>;
  missedHeatmap: Array<DepartmentRef & { months: Array<number | null> }>;
  departments: Array<DepartmentRef & { people: number; daysIn: number; late: number; leave: number; unpaid: number; missed: number }>;
  months: Array<{ month: string; state: MonthState }>;
}

// ── Me ────────────────────────────────────────────────────────────────────

export type MyDayState = 'IN' | 'IN_LATE' | 'LEAVE' | 'NOT_IN' | 'TO_CHECK' | 'OFF' | 'NO_RESULT' | 'FUTURE';

export interface MyData {
  month: string;
  today: string;
  asOf: string | null;
  numbers: {
    cameIn: string | null;
    workedToday: { minutes: number | null; shiftMinutes: number | null };
    daysIn: OfCount;
    late: number | null;
    leaveLeft: number | null;
    toFix: number | null;
  };
  todayProgress: { cameIn: string | null; shiftStart: string | null; shiftEnd: string | null; workedMinutes: number | null; shiftMinutes: number | null };
  calendar: Array<{ date: string; state: MyDayState; lateMinutes: number | null }>;
  leave: {
    annual: { balance: number | null; allocation: number | null };
    compOff: { available: number | null };
  };
  asked: { waiting: number; approvedThisMonth: number; notApprovedThisMonth: number };
  week: Array<{ date: string; workedMinutes: number | null; shiftMinutes: number | null }>;
}

// ── Night Blue dashboard (GET /insights/attendance/dashboard) ─────────────
//
// Percentages are allowed on this dashboard (owner decision, Night Blue
// spec); the server still sends counts only and the page works out shares.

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
    /** People on the Today period; person-days on longer periods. */
    present: OfCount;
    late: number | null;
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
