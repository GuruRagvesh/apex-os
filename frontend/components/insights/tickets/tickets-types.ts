// Response shape of GET /insights/tickets/dashboard (dashboard 04, Work and Output),
// mirrored from backend/src/modules/platform/insights/tickets/tickets-insights.types.ts
// (WorkDashboardData). The frontend never imports backend files; keep this copy in step by hand.
//
// Hours arrive as whole seconds so every total equals the sum of its groups.
// A group whose field is empty has id null and is named "No department" / "No type".

export type WorkPeriodKind = 'today' | 'week' | 'month' | 'year';

export type WorkKpiKey = 'totalHours' | 'outputsDelivered' | 'avgHoursPerOutput' | 'pendingApproval' | 'automatableHours' | 'reworkRate';
export type WorkChartKey =
  | 'hoursByMonth'
  | 'hoursByWorkType'
  | 'hoursByDepartment'
  | 'hoursVsOutputsByPerson'
  | 'hoursPerOutputTrend'
  | 'hoursByAutomationRating';

export interface WorkDashboardData {
  period: { kind: WorkPeriodKind; key: string; from: string; to: string; until: string };
  kpis: {
    totalHours: { seconds: number; /** Shown as it is: the server's shared Total Hours text. */ text: string; longRunningTimers: number; subLabel: string | null };
    outputsDelivered: null;
    avgHoursPerOutput: null;
    pendingApproval: number;
    automatableHours: null;
    /** percent: one decimal, worked out on the server. */
    reworkRate: { percent: number | null; reworked: number; completed: number };
  };
  charts: {
    hoursByMonth: { fy: string; from: string; to: string; rows: Array<{ key: string; seconds: number | null }> };
    hoursByWorkType: Array<{ id: string | null; name: string; seconds: number }>;
    hoursByDepartment: Array<{ id: string | null; name: string; seconds: number; outputs: null }>;
    hoursVsOutputsByPerson: null;
    hoursPerOutputTrend: null;
    hoursByAutomationRating: null;
  };
  notAvailable: Partial<Record<WorkKpiKey | WorkChartKey, string>>;
  flags: Record<WorkKpiKey | WorkChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** "No department" has id NO_DEPARTMENT_FILTER (../insights-types). */
    departments: Array<{ id: string; name: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface WorkDashboardQuery {
  period?: WorkPeriodKind;
  date?: string;
  month?: string;
  fy?: string;
  departmentId?: string;
  personId?: string;
}
