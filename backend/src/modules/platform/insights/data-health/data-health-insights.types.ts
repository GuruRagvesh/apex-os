/**
 * Response shape of GET /api/insights/data-health.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores or rankings of people. "X of Y" is two numbers.
 *  - Person lists are sorted A to Z by name.
 *  - No email, no typed manager text: only names and departments.
 */
import type { DepartmentRef, MonthState, OfCount } from '../attendance/attendance-insights.types';
import type {
  AgeBucket,
  DataHealthChartKey,
  DataHealthKpiKey,
  Fixer,
  MissingKey,
  PersonIssueKey,
  ProblemKey,
  UploadState,
} from './data-health.definitions';

export interface FixFirstRow {
  key: ProblemKey;
  problem: string;
  /** Null when it cannot be worked out (shown as —). */
  count: number | null;
  fixer: Fixer;
  pages: string[];
}

export interface MissingPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  missing: MissingKey[];
}

export interface UploadRow {
  id: string;
  kind: 'ATTENDANCE' | 'ASSET';
  /** When it was uploaded (ISO instant). */
  at: string;
  rowsOk: number | null;
  rowsWithErrors: number | null;
  state: UploadState;
}

export interface DataHealthData {
  /** Company today, 'yyyy-MM-dd'. */
  today: string;
  fy: string;
  fyFrom: string;
  fyTo: string;
  numbers: {
    peopleMissing: number;
    /** Null when attendance processing is not official or the company calendar cannot be resolved. */
    daysToCheck: number | null;
    requestsWaiting: number;
    uploadErrors: number;
    monthsOpen: OfCount;
    setupProblems: number;
  };
  /** Why daysToCheck is null, in one sentence; null when it is known. */
  daysToCheckNote: string | null;
  fixFirst: FixFirstRow[];
  waiting: {
    buckets: Record<AgeBucket, number>;
    /** Open items with no date to measure from (left out of the buckets). */
    undated: number;
  };
  people: MissingPerson[];
  /** Null: past open and fixed counts are not kept (a problem that comes back loses its old fix date). */
  trend: null;
  trendNote: string;
  months: Array<{ month: string; state: MonthState }>;
  uploads: UploadRow[];
}

// ── Night Blue dashboard: GET /api/insights/data-health/dashboard ─────────

/** Counts of the issues tied to a person, one per type. */
export type PersonIssueCounts = Record<PersonIssueKey, number>;

export interface DataHealthDashboardData {
  /** The chosen company year, April to March, and the last day counted. */
  period: { fy: string; from: string; to: string; until: string };
  kpis: {
    /** Open tickets missing a field, out of open tickets in scope. */
    ticketsMissingFields: { value: number; of: number };
    selfApprovals: number;
    longTimers: number;
    slowReviews: number;
    peopleMissing: number;
    monthsNotClosed: OfCount;
  };
  charts: {
    /** One row per month of the year; null for months not reached. */
    issuesByMonth: Array<{ month: string } & { [K in Exclude<PersonIssueKey, 'peopleMissing'>]: number | null }>;
    issuesByType: Record<DataHealthKpiKey, number | null>;
    /** Every department with an issue or an open ticket, "No department" included (id and name null). */
    issuesByDepartment: Array<DepartmentRef & PersonIssueCounts & { total: number }>;
    ticketsVsIssues: Array<DepartmentRef & { openTickets: number; issues: number }>;
    /** Issues open at each month end (now for the current month); null for months not reached. */
    openIssuesTrend: Array<{ month: string; longTimers: number | null; slowReviews: number | null }>;
    selfApprovalsByDepartment: Array<DepartmentRef & { selfApprovals: number }>;
  };
  flags: Record<DataHealthKpiKey | DataHealthChartKey, boolean>;
  filters: {
    fy: string;
    years: string[];
    departmentId: string | null;
    personId: string | null;
    /** "No department" is sent as id null when someone in scope has none. */
    departments: DepartmentRef[];
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
