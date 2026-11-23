/**
 * Response shape of GET /api/insights/leave/dashboard (dashboard 02, Night Blue).
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - Percentages are sent by the server (percentOf), never worked out on the page.
 */
import type { LeaveChartKey, LeaveKind, LeaveKpiKey } from './leave.definitions';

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
  /** The financial year charts 1 and 5 cover (TVAService.financialYearBounds, so its start month is the company setting): the one holding the period's first day. */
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
  /** Percentages shown next to the KPIs (percentOf: one decimal, null when the whole is 0 or unknown). */
  percents: {
    /** On Leave Today of active headcount in scope. */
    onLeaveToday: number | null;
    /** Unpaid Days of Leave Days plus Unpaid Days: the share the Unpaid Days flag uses. */
    unpaidOfLeaveDays: number | null;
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
