// Response shape of GET /api/insights/sales/dashboard (insights dashboard 08).
// Mirrors SalesDashboardData in
// backend/src/modules/platform/insights/sales/sales-insights.types.ts
// (the frontend never imports backend files).

export type SalesPeriodKind = 'today' | 'week' | 'month' | 'year';

export type SalesKpiKey = 'newLeads' | 'followupsDue' | 'followupsMissed' | 'openDeals' | 'dealsWon' | 'valueWon';
export type SalesChartKey =
  | 'leadsByMonth'
  | 'leadsBySource'
  | 'leadsAndWonByOwner'
  | 'followupsVsWonByOwner'
  | 'valueWonTrend'
  | 'openDealsByStage';

export interface SalesDashboardData {
  period: { kind: SalesPeriodKind; key: string; from: string; to: string; until: string };
  today: string;
  kpis: {
    newLeads: number;
    followupsDue: number;
    /** Not available yet: always null ("—"). */
    followupsMissed: null;
    openDeals: null;
    dealsWon: null;
    valueWon: null;
  };
  /** Waiting follow-ups whose date is not a plain date: left out of Follow-ups Due. */
  leftOutFollowups: number;
  charts: {
    /** Months after this one are null (a gap, never 0). */
    leadsByMonth: { fy: string; rows: Array<{ key: string; leads: number | null }> };
    /** "No source" is its own slice; sums to kpis.newLeads. */
    leadsBySource: Array<{ source: string | null; label: string; leads: number }>;
    /** A to Z, "No owner" last; sums to kpis.newLeads. Deals won not available. */
    leadsAndWonByOwner: Array<{
      userId: string | null;
      name: string;
      department: { id: string | null; name: string | null };
      hasLeft: boolean;
      leads: number;
      dealsWon: null;
    }>;
    followupsVsWonByOwner: null;
    valueWonTrend: null;
    openDealsByStage: null;
  };
  notAvailable: Record<string, string>;
  flags: Record<SalesKpiKey | SalesChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    departments: Array<{ id: string; name: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

/** Query of GET /insights/sales/dashboard. Every field only narrows or picks a period. */
export interface SalesDashboardQuery {
  period: SalesPeriodKind;
  month?: string;
  departmentId?: string;
  personId?: string;
}
