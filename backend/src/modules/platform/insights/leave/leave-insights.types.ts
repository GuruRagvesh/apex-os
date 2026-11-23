/**
 * Response shape of GET /api/insights/leave.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores or rankings of people. "X of Y" is two numbers.
 *  - Person lists are sorted A to Z by name.
 */
import type { DepartmentRef, OfCount } from '../attendance/attendance-insights.types';
import type { LeaveChartKey, LeaveKind, LeaveKpiKey } from './leave.definitions';

export type DayLeave = 'FULL' | 'HALF' | null;

export interface WhoIsOffPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  /** Monday to Sunday of this week. */
  days: DayLeave[];
}

export interface WaitingLine {
  count: number;
  /** Days the oldest request in this line has waited; null when there is none. */
  oldestWaitDays: number | null;
}

export interface BalanceRow {
  userId: string;
  name: string;
  department: DepartmentRef;
  /** Paid leave left of this year's allocation; both null when leave setup is pending, a request cannot be measured, or paid leave is marked approved before its approval chain completed. */
  left: OfCount;
  /** Approved paid leave days this year; null when a request cannot be measured or is approved before its chain completed. */
  taken: number | null;
  /** Comp off credits available today. */
  compOffLeft: number;
  /** Unpaid leave days this year so far, from the day records; null when there are none or attendance is not official. */
  unpaidDays: number | null;
}

export interface LeaveData {
  /** The day the page is about ('yyyy-MM-dd', company time). */
  date: string;
  week: { from: string; to: string };
  nextWeek: { from: string; to: string };
  month: string;
  fy: string;
  /** True when stored day records are the official attendance record; the numbers that read them are null otherwise. */
  dayRecordsOfficial: boolean;
  /**
   * Approved requests still at a review step (approval stage not COMPLETE),
   * touching this financial year, this week or next week. Counted as leave
   * here; the attendance evaluator does not record them as leave yet (FU6).
   */
  approvedAtReviewStep: number;
  numbers: {
    onLeaveToday: number;
    needAnswer: WaitingLine;
    leaveDaysThisMonth: number | null;
    unpaidDaysThisMonth: number | null;
    /** Approved leave days this month whose paid/unpaid split is not settled; in neither number above. */
    unsettledDaysThisMonth: number | null;
    offNextWeek: number;
    owesProof: { count: number; overdue: number };
  };
  whoIsOff: {
    /** Monday to Sunday: people off that day, half days counting half. */
    days: Array<{ date: string; people: number }>;
    people: WhoIsOffPerson[];
  };
  waiting: { manager: WaitingLine; hr: WaitingLine; proof: WaitingLine };
  /** Null when stored day records are not official. */
  byMonth: Array<{ month: string; paid: number | null; unpaid: number | null }> | null;
  kinds: {
    /** Days per kind; null for a kind when one of its requests cannot be measured yet. */
    planned: number | null;
    emergency: number | null;
    halfDays: number | null;
    compOff: number | null;
    unpaid: number | null;
    /** Approved requests this year whose length could not be measured (leave setup pending). */
    unmeasured: number;
  };
  balances: BalanceRow[];
  departmentsNextWeek: Array<DepartmentRef & { off: number; people: number }>;
}

// ── Night Blue dashboard: GET /api/insights/leave/dashboard ─────────────────
// Counts are sent; the page may show percentages of them.

export type LeavePeriodKind = 'week' | 'month' | 'year';

/** A department group. The empty group has id null and the "No department" label. */
export interface DepartmentGroup {
  id: string | null;
  label: string;
}

export interface LeaveDashboardData {
  period: {
    kind: LeavePeriodKind;
    /** 'yyyy-MM-dd' (week Monday), 'yyyy-MM' or 'yyyy-yyyy'. */
    key: string;
    from: string;
    to: string;
    /** Last day whose day records are counted: the earlier of `to` and yesterday. Before `from` when none is. */
    until: string;
  };
  /** Company today: the day of the "now" numbers. */
  today: string;
  nextWeek: { from: string; to: string };
  /** The year (April to March) charts 1 and 5 cover: the one holding the period's first day. */
  fy: { label: string; from: string; to: string };
  /** True when stored day records are the official attendance record; the numbers that read them are null otherwise. */
  dayRecordsOfficial: boolean;
  kpis: {
    onLeaveToday: { value: number; headcount: number };
    pendingRequests: { value: number; oldestWaitDays: number | null; manager: number; hr: number; proof: number };
    leaveDays: number | null;
    unpaidDays: number | null;
    offNextWeek: { value: number; headcount: number };
    avgApprovalTime: { hours: number | null; approvals: number };
  };
  charts: {
    /** One row per month of `fy`; null values for months not reached or with no records. Null when day records are not official. */
    byMonth: Array<{ month: string; paid: number | null; unpaid: number | null }> | null;
    /** Measured days per kind; `unmeasured` requests are in no slice. */
    byType: { slices: Array<{ kind: LeaveKind; label: string; days: number }>; unmeasured: number };
    /** Same days as the Leave Days and Unpaid Days KPIs. Null when day records are not official. */
    paidVsUnpaidByDepartment: Array<DepartmentGroup & { paid: number; unpaid: number }> | null;
    /** leaveDays null when day records are not official. */
    leaveVsHeadcount: Array<DepartmentGroup & { leaveDays: number | null; headcount: number }>;
    approvalTimeTrend: Array<{ month: string; avgHours: number | null; approvals: number }>;
    pendingByDepartment: Array<DepartmentGroup & { manager: number; hr: number; proof: number; oldestWaitDays: number | null }>;
  };
  /** "Needs attention", decided on the server from LEAVE_FLAG_RULES. */
  flags: Record<LeaveKpiKey | LeaveChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** Department choices: the reader's whole scope, active people only. The empty group's value is NO_DEPARTMENT_FILTER. */
    departments: Array<{ value: string; label: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
