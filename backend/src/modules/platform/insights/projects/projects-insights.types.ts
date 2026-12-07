/** Response shape of GET /api/insights/projects/dashboard (dashboard 05, Accounts and Projects). */
import type { DashboardPeriodKind, DepartmentRef, SeriesBucket } from '../attendance/attendance-insights.types';
import type { ProjectsChartKey, ProjectsKpiKey } from './projects.definitions';

// ── Night Blue dashboard: GET /api/insights/projects/dashboard ───────────

/**
 * A department group. `label` is the department name, or "No department"
 * when the row has none (empty groups are never dropped).
 */
export interface DepartmentGroup extends DepartmentRef {
  label: string;
}

/** Hours split into tickets in a project and tickets with no project ("No project"). Seconds; null = bucket not reached yet. */
export interface ProjectSplit {
  projectSeconds: number;
  noProjectSeconds: number;
}

export interface ProjectsDashboardData {
  period: { kind: DashboardPeriodKind; from: string; to: string; until: string; key: string };
  /** Company today: Active Projects and Projects Behind are counted on this day. */
  today: string;
  kpis: {
    /** Always null: not available yet. */
    activeAccounts: null;
    activeProjects: number;
    totalHours: { seconds: number; /** The card's text, from formatTrackedHours (shared by 04, 05 and 09). */ text: string; longRunningTimers: number; subLabel: string | null };
    /** Always null: not available yet. */
    outputsDelivered: null;
    /** percent: percentOf(value, of), one decimal; null when there are no active projects. */
    projectsBehind: { value: number; of: number; percent: number | null };
    /** percent: percentOf(seconds, ofSeconds), one decimal; null when there are no hours. */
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
  /** Cards that show "—" or "Not available yet", and the missing field. */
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
