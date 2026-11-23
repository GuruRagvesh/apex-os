/**
 * Response shape of GET /api/insights/data-health/dashboard.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - Percentages are worked out on the server (percentOf); no scores or rankings of people.
 *  - No email, no typed manager text: only names and departments.
 */
import type { DepartmentRef, OfCount } from '../attendance/attendance-insights.types';
import type { DataHealthChartKey, DataHealthKpiKey, MissingKey, PersonIssueKey } from './data-health.definitions';

/** A person in scope missing at least one detail (People Missing Details). */
export interface MissingPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  missing: MissingKey[];
}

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
  /** Shares shown on screen, worked out here with percentOf (one decimal; null when the whole is 0). */
  percents: {
    /** Tickets Missing Fields out of open tickets. */
    ticketsMissingFields: number | null;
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
