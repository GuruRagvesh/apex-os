/**
 * Response shapes of the insights endpoints, mirrored from the backend
 * (backend/src/modules/platform/insights/attendance/attendance-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores or rankings of people. "X of Y" is two numbers.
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

export type TodayState = 'IN' | 'IN_LATE' | 'LEAVE' | 'NOT_IN' | 'TO_CHECK';

export interface TodayPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  state: TodayState;
  forgotPunchOut: boolean;
  cameIn: string | null;
  left: string | null;
  workedMinutes: number | null;
}

export interface TodayData {
  date: string;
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
    buckets: Array<{ from: string; count: number }>;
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
  expectedDays: number;
  late: number;
  leave: number;
  missed: number;
}

export type MonthCloseState = 'OPEN' | 'REVIEWING' | 'FINALIZED' | 'SENT';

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
    monthState: MonthCloseState;
  };
  calendar: { resolved: boolean; workingDays: number | null };
}

// ── Year ──────────────────────────────────────────────────────────────────

export type MonthState = MonthCloseState | 'NOT_REACHED';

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

// ── Availability ──────────────────────────────────────────────────────────

export type DashboardKeyName =
  | 'attendance' | 'leave' | 'workday' | 'tickets' | 'projects'
  | 'people' | 'assets' | 'sales' | 'company' | 'dataHealth';

export interface Availability {
  audience: AudienceKind;
  dashboards: Record<DashboardKeyName, boolean>;
}
