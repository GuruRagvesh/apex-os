// Response shape of GET /api/insights/data-health/dashboard (insights dashboard 10),
// mirrored from backend/src/modules/platform/insights/data-health/data-health-insights.types.ts.
// The frontend never imports backend files; keep this copy in step by hand.
import type { DepartmentRef, OfCount } from '../insights-types';

export type DataHealthKpiKey = 'ticketsMissingFields' | 'selfApprovals' | 'longTimers' | 'slowReviews' | 'peopleMissing' | 'monthsNotClosed';
export type DataHealthChartKey =
  | 'issuesByMonth'
  | 'issuesByType'
  | 'issuesByDepartment'
  | 'ticketsVsIssues'
  | 'openIssuesTrend'
  | 'selfApprovalsByDepartment';
export type PersonIssueKey = 'ticketsMissingFields' | 'selfApprovals' | 'longTimers' | 'slowReviews' | 'peopleMissing';
export type PersonIssueCounts = Record<PersonIssueKey, number>;

/** Department filter value for people with no department (backend NO_DEPARTMENT_FILTER). */
export const NO_DEPARTMENT_FILTER = 'none';

export interface DataHealthDashboardData {
  period: { fy: string; from: string; to: string; until: string };
  kpis: {
    ticketsMissingFields: { value: number; of: number };
    selfApprovals: number;
    longTimers: number;
    slowReviews: number;
    peopleMissing: number;
    monthsNotClosed: OfCount;
  };
  charts: {
    issuesByMonth: Array<{
      month: string;
      ticketsMissingFields: number | null;
      selfApprovals: number | null;
      longTimers: number | null;
      slowReviews: number | null;
    }>;
    issuesByType: Record<DataHealthKpiKey, number | null>;
    issuesByDepartment: Array<DepartmentRef & PersonIssueCounts & { total: number }>;
    ticketsVsIssues: Array<DepartmentRef & { openTickets: number; issues: number }>;
    openIssuesTrend: Array<{ month: string; longTimers: number | null; slowReviews: number | null }>;
    selfApprovalsByDepartment: Array<DepartmentRef & { selfApprovals: number }>;
  };
  flags: Record<DataHealthKpiKey | DataHealthChartKey, boolean>;
  filters: {
    fy: string;
    years: string[];
    departmentId: string | null;
    personId: string | null;
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface DataHealthDashboardQuery {
  fy?: string;
  departmentId?: string;
  personId?: string;
}
