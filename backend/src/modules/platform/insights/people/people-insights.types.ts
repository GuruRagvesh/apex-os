/**
 * Response shape of GET /api/insights/people.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, salaries, pay amounts, emails, phone numbers or documents.
 *  - Person lists are A to Z by name.
 */
import type { DepartmentRef } from '../attendance/attendance-insights.types';
import type { FinalPayState, PeopleChartKey, PeopleKpiKey, StepState } from './people.definitions';

export interface MonthPoint {
  /** 'yyyy-MM'. */
  month: string;
  /** The day counted: the month's last day, or the page's day for its own month. Null for a month still ahead. */
  countedOn: string | null;
  people: number | null;
  joined: number | null;
  left: number | null;
}

export interface DepartmentCount extends DepartmentRef {
  people: number;
}

export interface ComingRow {
  userId: string;
  name: string;
  /** The person's department today. */
  department: DepartmentRef;
  kind: 'JOINING' | 'LEAVING' | 'MOVING';
  date: string;
  /** For a move: the department they move to. */
  toDepartment: DepartmentRef | null;
}

export interface ExitRowView {
  exitCaseId: string;
  userId: string;
  name: string;
  department: DepartmentRef;
  lastWorkingDay: string;
  /** True while the last working day is today or later. */
  servingNotice: boolean;
  handover: StepState;
  assetsReturned: StepState;
  otherChecks: { done: number; of: number };
  finalPay: FinalPayState;
}

export interface StaffKind {
  /** As typed on the profiles; null = not set. */
  kind: string | null;
  people: number;
}

export interface PeopleData {
  /** The day the page is about ('yyyy-MM-dd', company time). */
  date: string;
  today: string;
  isToday: boolean;
  month: { from: string; to: string };
  year: { label: string; from: string; to: string };
  numbers: {
    worksHere: number;
    joinedThisMonth: number;
    leftThisMonth: number;
    /** Null for an earlier day. */
    servingNotice: number | null;
    onProbation: number | null;
    exitsNotFinished: number | null;
  };
  /** People with neither an employment record nor a joining date: left out of every count. */
  leftOutNoDates: number;
  /** Sign-in switched off and no end date on `date` (deactivated or archived, period still open): left out of every "works here" count. */
  leftOutSignInOff: number;
  /** Working today with no probation status recorded. Null for an earlier day. */
  probationNotRecorded: number | null;
  /** One point per month of the financial year. */
  months: MonthPoint[];
  /** People working today by department, A to Z; null for an earlier day. */
  departments: DepartmentCount[] | null;
  /** Today to 30 days ahead, A to Z; null for an earlier day. */
  coming: { from: string; to: string; rows: ComingRow[] } | null;
  /** Always null: no probation end date is stored. */
  probationEnding: null;
  probationEndingNote: string;
  /** Open exit cases, A to Z; null for an earlier day. */
  exits: ExitRowView[] | null;
  /** People working today by employment type; null for an earlier day. */
  staffKinds: StaffKind[] | null;
}

// ── Night Blue dashboard: GET /api/insights/people/dashboard ────────────────
//
// Percentages are allowed on this layout (owner, 21 Nov 2026); the page works
// them out from the counts below. Group labels come from the server, the empty
// group included ("No department", "No type").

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
