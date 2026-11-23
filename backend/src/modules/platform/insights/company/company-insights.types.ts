/**
 * Response shapes of GET /api/insights/company (CompanyData, the older page)
 * and GET /api/insights/company/dashboard (CompanyDashboardData, Night Blue).
 *
 * The rules below are CompanyData's. CompanyDashboardData's filter choices
 * list the people in the reader's scope, as every Night Blue dashboard does.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores, ratings or rankings.
 *  - Departments only: no field here holds a person's name or id.
 */
import type { AgeBucket } from '../data-health/data-health.definitions';
import type { DashboardPeriodKind, DepartmentRef, OfCount } from '../attendance/attendance-insights.types';
import type { CompanyChartKey, CompanyKpiKey, DepartmentRow, SourceKey, SourceState, WeekFlow } from './company.definitions';

export interface CompanyData {
  /** Company today, 'yyyy-MM-dd'. */
  today: string;
  /** The newest time any source worked its numbers out (ISO instant); null when no source could be read. */
  asOf: string | null;
  /** How each source answered this time. */
  sources: Record<SourceKey, SourceState>;
  /**
   * Why each source has no numbers (null when it was read): "Not switched on
   * yet" when its dashboard's switch is off, else the processing or failure
   * sentence. Every number and visual part from that source is null.
   */
  sourceNotes: Record<SourceKey, string | null>;
  numbers: {
    /** 01 Attendance today: in, out of expected. */
    inToday: OfCount;
    /** 02 Leave: approved leave covering today, half days counting half. */
    onLeaveToday: number | null;
    /** 04 Tickets: overdue right now. */
    ticketsOverdue: number | null;
    /** 05 Projects: behind. */
    projectsBehind: number | null;
    /** 06 People: joined and left this month. */
    joinedThisMonth: number | null;
    leftThisMonth: number | null;
    /** 10 Data health: requests waiting for a decision. */
    waitingForDecision: number | null;
  };
  /** One sentence when attendance processing is not official; null otherwise. */
  attendanceNote: string | null;
  /** 01 Attendance today, where everyone expected is now. Null when not official or not read. */
  todayStates: { in: number; inLate: number; leave: number; notIn: number; toCheck: number; expected: number } | null;
  /** 01 Attendance this month: people in on a usual day, out of expected. Null when it cannot be worked out. */
  usualDay: OfCount | null;
  /** Null only when none of the department sources could be read. */
  departments: DepartmentRow[] | null;
  /** 10 Data health: open items by how long they have waited. */
  waiting: { buckets: Record<AgeBucket, number>; undated: number } | null;
  /** 04 Tickets' days added up by reporting week; whole weeks only, plus this week so far. */
  ticketWeeks: WeekFlow[] | null;
  /** 05 Projects. */
  projects: { running: number; onTrack: number; behind: number; onHold: number; notStartedYet: number } | null;
  /** 10 Data health. */
  trust: {
    peopleMissing: number | null;
    daysToCheck: number | null;
    /** Why daysToCheck is null; null when it is known. */
    daysToCheckNote: string | null;
  } | null;
}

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
    /** The reader's whole scope, active people only. id null = "No department" (send NO_DEPARTMENT_ID to choose it). */
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
