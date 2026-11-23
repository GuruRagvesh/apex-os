/**
 * Response shape of GET /api/insights/people/dashboard, mirrored from the
 * backend (backend/src/modules/platform/insights/people/people-insights.types.ts,
 * PeopleDashboardData). The frontend never imports backend files; keep this
 * copy in step by hand.
 */

export type PeopleDashboardPeriodKind = 'today' | 'week' | 'month' | 'year';

export type PeopleKpiKey = 'headcount' | 'joined' | 'left' | 'onProbation' | 'servingNotice' | 'peopleOnThreePlusAccounts';
export type PeopleChartKey =
  | 'joinersLeaversByMonth'
  | 'headcountByDepartment'
  | 'staffTypeByDepartment'
  | 'accountsVsHoursByPerson'
  | 'headcountTrend'
  | 'probationEndingByDepartment';

/** A department group: id, or NO_DEPARTMENT_FILTER ('none', insights-types.ts) for the empty group, and its label. */
export interface PeopleGroupRef {
  id: string;
  label: string;
}

export interface PeopleDashboardData {
  period: { kind: PeopleDashboardPeriodKind; from: string; to: string; until: string; key: string };
  today: string;
  reachesToday: boolean;
  kpis: {
    headcount: { value: number; leftOutNoDates: number; leftOutSignInOff: number };
    joined: number;
    left: number;
    onProbation: { value: number; notRecorded: number } | null;
    servingNotice: number | null;
    /** Serving Notice as a share of Headcount, one decimal, worked out on the server. */
    servingNoticePercent: number | null;
    peopleOnThreePlusAccounts: null;
  };
  charts: {
    joinersLeaversByMonth: { year: { label: string; from: string; to: string }; rows: Array<{ month: string; joined: number | null; left: number | null }> };
    headcountByDepartment: { total: number; rows: Array<PeopleGroupRef & { people: number }> } | null;
    staffTypeByDepartment: {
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
    departments: PeopleGroupRef[];
    people: Array<{ id: string; name: string; departmentId: string }>;
  };
}

export interface PeopleDashboardQuery {
  period?: PeopleDashboardPeriodKind;
  month?: string;
  departmentId?: string;
  personId?: string;
}
