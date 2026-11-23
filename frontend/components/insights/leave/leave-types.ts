/**
 * Response shape of GET /api/insights/leave/dashboard (dashboard 02, Night
 * Blue), mirrored from the backend
 * (backend/src/modules/platform/insights/leave/leave-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 *
 * A number that cannot be worked out is null ("—"), never 0.
 */

export type LeavePeriodKind = 'week' | 'month' | 'year';

export type LeaveKpiKey = 'onLeaveToday' | 'pendingRequests' | 'leaveDays' | 'unpaidDays' | 'offNextWeek' | 'avgApprovalTime';
export type LeaveChartKey =
  | 'byMonth'
  | 'byType'
  | 'paidVsUnpaidByDepartment'
  | 'leaveVsHeadcount'
  | 'approvalTimeTrend'
  | 'pendingByDepartment';

/** Department filter value for people with no department (backend leave.definitions.ts NO_DEPARTMENT_FILTER). */
export const NO_DEPARTMENT_FILTER = 'no-department';

/** A department group; the empty group has id null and the server's "No department" label. */
export interface DepartmentGroup {
  id: string | null;
  label: string;
}

export interface LeaveDashboardData {
  period: { kind: LeavePeriodKind; key: string; from: string; to: string; until: string };
  today: string;
  nextWeek: { from: string; to: string };
  fy: { label: string; from: string; to: string };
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
    byMonth: Array<{ month: string; paid: number | null; unpaid: number | null }> | null;
    byType: { slices: Array<{ kind: string; label: string; days: number }>; unmeasured: number };
    paidVsUnpaidByDepartment: Array<DepartmentGroup & { paid: number; unpaid: number }> | null;
    leaveVsHeadcount: Array<DepartmentGroup & { leaveDays: number | null; headcount: number }>;
    approvalTimeTrend: Array<{ month: string; avgHours: number | null; approvals: number }>;
    pendingByDepartment: Array<DepartmentGroup & { manager: number; hr: number; proof: number; oldestWaitDays: number | null }>;
  };
  /** "Needs attention", decided on the server. */
  flags: Record<LeaveKpiKey | LeaveChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    departments: Array<{ value: string; label: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface LeaveDashboardQuery {
  period?: LeavePeriodKind;
  month?: string;
  fy?: string;
  date?: string;
  departmentId?: string;
  personId?: string;
}
