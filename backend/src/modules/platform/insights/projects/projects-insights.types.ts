/**
 * Response shape of GET /api/insights/projects.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores, ratings or rankings of people. "N of N" is two numbers.
 *  - Project lists are A to Z by project name unless a field says otherwise;
 *    people inside a project are A to Z by name (membership, not a ranking).
 *  - Dates are calendar days 'yyyy-MM-dd'.
 */
import type { DashboardPeriodKind, DepartmentRef, SeriesBucket } from '../attendance/attendance-insights.types';
import type { ProjectsChartKey, ProjectsKpiKey } from './projects.definitions';

export interface ProjectRef {
  id: string;
  /** The project's own code, e.g. "PRJ-004". */
  code: string;
  name: string;
}

export interface ProgressRow extends ProjectRef {
  /** Finished tickets (dashboard 04's "finished"). */
  done: number;
  /** Open plus finished tickets. 0 when the project has no tickets yet. */
  of: number;
}

export interface DueSoonRow extends ProjectRef {
  endDate: string;
  behind: boolean;
}

export interface StageNowRow extends ProjectRef {
  department: DepartmentRef;
  /** The stage in progress; null when none is. */
  stage: { name: string; endDate: string | null } | null;
  /** Stages finished or skipped, and all stages. steps = 0 when the project has no stages. */
  stepsDone: number;
  steps: number;
  endDate: string | null;
  behind: boolean;
}

export interface OverdueWorkRow extends ProjectRef {
  /** Open tickets past their due time. */
  overdue: number;
  /** All open tickets of the project. */
  open: number;
}

export interface PastEndRow extends ProjectRef {
  endDate: string;
  /** Whole days since the planned end day. */
  daysPast: number;
}

export interface MemberRow extends ProjectRef {
  people: Array<{ id: string; name: string; role: string }>;
}

export interface ProjectsData {
  today: string;
  month: { from: string; to: string };
  year: { label: string; from: string; to: string };
  numbers: {
    running: number;
    onTrack: number;
    behind: number;
    endThisMonth: number;
    openTickets: number;
    /** Always null: a project does not record the day it was finished. */
    finishedThisYear: number | null;
  };
  finishedThisYearReason: string;
  /** Projects in view that are not running, so not counted above. */
  notRunning: { onHold: number; notStartedYet: number };
  /** Running projects, A to Z. */
  progress: ProgressRow[];
  /** Tickets in running projects left out of "N of N": waiting for creation approval, refused or cancelled. */
  ticketsLeftOut: number;
  /** Running projects ending today or within the next 30 days, soonest first. */
  dueSoon: {
    until: string;
    /** Last day of this week (Sunday) and of next week. */
    weekTo: string;
    nextWeekTo: string;
    rows: DueSoonRow[];
  };
  /** Running projects, A to Z. */
  stages: StageNowRow[];
  /** Running projects with overdue tickets, most overdue tickets first, then A to Z. */
  overdueWork: OverdueWorkRow[];
  late: {
    /** Running projects past their planned end day, longest past first, then A to Z. */
    pastEnd: PastEndRow[];
    /** Running projects whose planned end day has not passed. */
    notPast: number;
    /** Running projects with no planned end day. */
    noEndDate: number;
    /** Finished projects (all time) in view; they cannot be compared. */
    finished: number;
    finishedReason: string;
  };
  /** Running projects, A to Z, each with its people A to Z. */
  members: MemberRow[];
  /** Members left out because they have left the company. */
  membersLeftOut: number;
}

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
    totalHours: { seconds: number; longRunningTimers: number; subLabel: string | null };
    /** Always null: not available yet. */
    outputsDelivered: null;
    projectsBehind: { value: number; of: number };
    unassignedHours: { seconds: number; ofSeconds: number };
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
    departmentId: string | null;
    personId: string | null;
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
