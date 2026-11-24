// Response of GET /api/insights/projects/dashboard (insights dashboard 05,
// Accounts and Projects). Mirrors ProjectsDashboardData in
// backend/src/modules/platform/insights/projects/projects-insights.types.ts.
import type { DashboardPeriodKind, DepartmentRef, SeriesBucket } from '../insights-types';

export type ProjectsKpiKey = 'activeAccounts' | 'activeProjects' | 'totalHours' | 'outputsDelivered' | 'projectsBehind' | 'unassignedHours';
export type ProjectsChartKey =
  | 'hoursByMonth'
  | 'hoursByAccount'
  | 'hoursByDepartment'
  | 'hoursVsOutputs'
  | 'activeProjectsTrend'
  | 'projectsBehindByDepartment';

/** A department group; `label` is "No department" when the rows have none. */
export interface DepartmentGroup extends DepartmentRef {
  label: string;
}

/** Hours in seconds on tickets in a project, and on tickets with no project ("No project"). */
export interface ProjectSplit {
  projectSeconds: number;
  noProjectSeconds: number;
}

export interface ProjectsDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  today: string;
  kpis: {
    activeAccounts: null;
    activeProjects: number;
    totalHours: { seconds: number; /** Shown as it is: the server's shared Total Hours text. */ text: string; longRunningTimers: number; subLabel: string | null };
    outputsDelivered: null;
    /** percent: server percentOf(value, of), one decimal; null when there are no active projects. */
    projectsBehind: { value: number; of: number; percent: number | null };
    /** percent: server percentOf(seconds, ofSeconds), one decimal; null when there are no hours. */
    unassignedHours: { seconds: number; ofSeconds: number; percent: number | null };
  };
  charts: {
    hoursByMonth: { bucket: SeriesBucket; rows: Array<{ key: string; projectSeconds: number | null; noProjectSeconds: number | null }> };
    hoursByAccount: null;
    hoursByDepartment: Array<DepartmentGroup & ProjectSplit>;
    hoursVsOutputs: null;
    activeProjectsTrend: { bucket: SeriesBucket; rows: Array<{ key: string; active: number | null }> };
    projectsBehindByDepartment: Array<DepartmentGroup & { behind: number; onTrack: number }>;
  };
  notAvailable: Record<'activeAccounts' | 'outputsDelivered' | 'hoursByAccount' | 'hoursVsOutputs', string>;
  flags: Record<ProjectsKpiKey | ProjectsChartKey, boolean>;
  filters: {
    /** A department id, NO_DEPARTMENT_FILTER, or null. */
    departmentId: string | null;
    personId: string | null;
    /** "No department" (id NO_DEPARTMENT_FILTER) last, when someone in scope has none. */
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface ProjectsDashboardQuery {
  period?: DashboardPeriodKind;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
}
