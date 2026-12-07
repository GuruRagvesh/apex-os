/**
 * Response shape of GET /api/insights/people/dashboard (dashboard 06, Night Blue).
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No salaries, pay amounts, emails, phone numbers or documents.
 *  - Percentages are worked out here on the server (percentOf), never on the page.
 *  - Person lists are A to Z by name.
 */
import type { PeopleChartKey, PeopleKpiKey } from './people.definitions';

// Group labels come from the server, the empty group included ("No department", "No type").

export type PeopleDashboardPeriodKind = 'today' | 'week' | 'month' | 'year';

export interface PeopleGroupRef {
  /** Department id, or NO_DEPARTMENT_FILTER for the "No department" group. */
  id: string;
  label: string;
}

export interface PeopleDashboardData {
  period: {
    kind: PeopleDashboardPeriodKind;
    from: string;
    to: string;
    /** The last day counted: the period end, or today for a period still running. */
    until: string;
    /** 'yyyy-MM-dd', 'yyyy-MM' or 'yyyy-yyyy'. */
    key: string;
  };
  today: string;
  /** True when `until` is today: the "today only" items are counted. */
  reachesToday: boolean;
  kpis: {
    headcount: { value: number; leftOutNoDates: number; leftOutSignInOff: number };
    joined: number;
    left: number;
    /** Null when the period does not reach today. */
    onProbation: { value: number; notRecorded: number } | null;
    servingNotice: number | null;
    /** Serving Notice as a share of Headcount, one decimal (percentOf); null when either is not known or Headcount is 0. */
    servingNoticePercent: number | null;
    /** Always null: no client account is stored. */
    peopleOnThreePlusAccounts: null;
  };
  charts: {
    /** One row per month of the financial year of `until`; months after it are null. */
    joinersLeaversByMonth: { year: { label: string; from: string; to: string }; rows: Array<{ month: string; joined: number | null; left: number | null }> };
    /** Null when the period does not reach today (department history is not stored). */
    headcountByDepartment: { total: number; rows: Array<PeopleGroupRef & { people: number }> } | null;
    staffTypeByDepartment: {
      /** Staff types, A to Z, "No type" last. */
      types: Array<{ key: string; label: string; people: number }>;
      rows: Array<PeopleGroupRef & { total: number; byType: Record<string, number> }>;
    } | null;
    accountsVsHoursByPerson: null;
    headcountTrend: { rows: Array<{ month: string; countedOn: string | null; people: number | null }> };
    probationEndingByDepartment: null;
  };
  notAvailable: Record<'peopleOnThreePlusAccounts' | 'accountsVsHoursByPerson' | 'probationEndingByDepartment', string>;
  flags: Record<PeopleKpiKey | PeopleChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** Departments of the people offered, A to Z, "No department" last when anyone has none. */
    departments: PeopleGroupRef[];
    /** People employed today in the reader's whole scope, A to Z. */
    people: Array<{ id: string; name: string; departmentId: string }>;
  };
}
