// Response shape of GET /api/insights/tickets/dashboard (dashboard 04, Work and Output).
//
// Hours are sent as whole SECONDS so every total equals the sum of its groups
// exactly; the page turns them into hours. A group whose field is empty keeps
// id null and is named "No department" / "No type" (never dropped).
import type { WorkChartKey, WorkKpiKey } from './tickets.definitions';

export type WorkPeriodKind = 'today' | 'week' | 'month' | 'year';

export interface WorkDashboardData {
  period: { kind: WorkPeriodKind; key: string; from: string; to: string; until: string };
  kpis: {
    totalHours: { seconds: number; /** The card's text, from formatTrackedHours (shared by 04, 05 and 09). */ text: string; longRunningTimers: number; subLabel: string | null };
    /** Not available yet (WORK_NOT_AVAILABLE): always null. */
    outputsDelivered: null;
    avgHoursPerOutput: null;
    pendingApproval: number;
    automatableHours: null;
    /** percent: one decimal, from the shared percentOf (null with no completed tickets). */
    reworkRate: { percent: number | null; reworked: number; completed: number };
  };
  charts: {
    /** Months of the financial year holding the period; a month not reached yet is null. */
    hoursByMonth: { fy: string; from: string; to: string; rows: Array<{ key: string; seconds: number | null }> };
    hoursByWorkType: Array<{ id: string | null; name: string; seconds: number }>;
    /** outputs: not available yet, always null. */
    hoursByDepartment: Array<{ id: string | null; name: string; seconds: number; outputs: null }>;
    hoursVsOutputsByPerson: null;
    hoursPerOutputTrend: null;
    hoursByAutomationRating: null;
  };
  /** Items the stored data cannot give, with the missing field. */
  notAvailable: Partial<Record<WorkKpiKey | WorkChartKey, string>>;
  /** "Needs attention", decided on the server from WORK_FLAG_RULES. */
  flags: Record<WorkKpiKey | WorkChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** "No department" has id NO_DEPARTMENT_FILTER (insights-shared.definitions.ts). */
    departments: Array<{ id: string; name: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
