/**
 * Response shape of GET /insights/company/dashboard (09 Business Overview,
 * Night Blue), mirrored by hand from
 * backend/src/modules/platform/insights/company/company-insights.types.ts
 * (CompanyDashboardData). The frontend never imports backend files.
 */
import type { DashboardPeriodKind, DepartmentRef } from '../insights-types';

export type CompanyKpiKey = 'businesses' | 'activeAccounts' | 'activeProjects' | 'totalHours' | 'outputsDelivered' | 'pendingApproval';
export type CompanyChartKey =
  | 'hoursByMonthAndBusiness'
  | 'hoursByBusiness'
  | 'hoursByDepartmentAndBusiness'
  | 'hoursVsOutputsByDepartment'
  | 'outputsTrendByBusiness'
  | 'pendingByDepartment';

/** Department filter value for "No department" (backend NO_DEPARTMENT_ID). */
export const NO_DEPARTMENT_ID = 'none';

export interface CompanyDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  kpis: {
    businesses: null;
    activeAccounts: null;
    activeProjects: number;
    totalHours: { seconds: number; longRunningTimers: number; subLabel: string | null };
    outputsDelivered: null;
    pendingApproval: { value: number; overWait: number };
  };
  charts: {
    pendingByDepartment: Array<DepartmentRef & { waiting: number; overWait: number }>;
  };
  hoursByProject: Array<{ id: string | null; name: string | null; seconds: number }>;
  notAvailable: Partial<Record<CompanyKpiKey | CompanyChartKey, string>>;
  flags: Record<CompanyKpiKey | CompanyChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface CompanyDashboardQuery {
  period?: DashboardPeriodKind;
  month?: string;
  departmentId?: string;
  personId?: string;
}
