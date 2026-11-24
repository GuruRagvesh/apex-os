/**
 * Response shape of GET /api/insights/company/dashboard (09 Business
 * Overview, Night Blue). A number that cannot be worked out is null, never 0.
 */
import type { DashboardPeriodKind, DepartmentRef } from '../attendance/attendance-insights.types';
import type { CompanyChartKey, CompanyKpiKey } from './company.definitions';

// ── Night Blue: 09 Business Overview, GET /api/insights/company/dashboard ──
// Percentages are allowed on Night Blue dashboards; this payload sends counts
// and seconds only. A part the stored data cannot give is null (KPI) or
// listed in `notAvailable` (chart), never 0.

export interface CompanyDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  kpis: {
    businesses: null;
    activeAccounts: null;
    activeProjects: number;
    totalHours: {
      seconds: number;
      /** The card's text, from formatTrackedHours (shared by 04, 05 and 09). */
      text: string;
      /** Running timers in view open for more than LONG_RUNNING_TIMER_HOURS; their time is in `seconds`. */
      longRunningTimers: number;
      /** Sub-label from the shared definition, or null when there are none. */
      subLabel: string | null;
    };
    outputsDelivered: null;
    pendingApproval: { value: number; overWait: number };
  };
  charts: {
    /** Pending approvals by department; the empty department is its own row (id null, "No department"). */
    pendingByDepartment: Array<DepartmentRef & { waiting: number; overWait: number }>;
  };
  /** Total Hours split by project; tickets with no project are one row (id null, "No project"). The rows add up to the total. */
  hoursByProject: Array<{ id: string | null; name: string | null; seconds: number }>;
  /** KPI and chart keys the stored data cannot give, with the missing field or model. */
  notAvailable: Partial<Record<CompanyKpiKey | CompanyChartKey, string>>;
  flags: Record<CompanyKpiKey | CompanyChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** The reader's whole scope, active people only. id null = "No department" (send NO_DEPARTMENT_FILTER to choose it). */
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
