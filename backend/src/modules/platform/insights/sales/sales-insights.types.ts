/**
 * Response shape of GET /api/insights/sales/dashboard.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0, with a reason.
 *  - Only stored leads and follow-ups are read; never sample data.
 *  - Person lists are A to Z by name. No ranking of people.
 */
import type { DepartmentRef } from '../attendance/attendance-insights.types';
import type { SalesChartKey, SalesKpiKey } from './sales.definitions';

export type SalesPeriodKind = 'today' | 'week' | 'month' | 'year';

export interface SalesDashboardData {
  /** The chosen period; `until` is the last day counted (never after today). */
  period: { kind: SalesPeriodKind; key: string; from: string; to: string; until: string };
  today: string;
  kpis: {
    /** Leads saved in the period. */
    newLeads: number;
    /** Waiting follow-ups set for today. */
    followupsDue: number;
    /** Not available yet: always null. */
    followupsMissed: null;
    openDeals: null;
    dealsWon: null;
    valueWon: null;
  };
  charts: {
    /** Slot 1: leads per month of the company financial year holding the period ('yyyy-MM-dd' bounds); months after today are null. */
    leadsByMonth: { fy: string; from: string; to: string; rows: Array<{ key: string; leads: number | null }> };
    /** Slot 2: new leads in the period by source; "No source" is its own slice. Sums to kpis.newLeads. */
    leadsBySource: Array<{ source: string | null; label: string; leads: number }>;
    /** Slot 3: new leads in the period per owner, A to Z, "No owner" last. Deals won not available (null). Sums to kpis.newLeads. */
    leadsAndWonByOwner: Array<{ userId: string | null; name: string; department: DepartmentRef; hasLeft: boolean; leads: number; dealsWon: null }>;
    /** Slots 4-6: not available yet. */
    followupsVsWonByOwner: null;
    valueWonTrend: null;
    openDealsByStage: null;
  };
  /** Percentages the page shows, worked out here (percentOf, one decimal; null when there are no new leads). */
  shares: {
    /** New leads in the period with no source, as a percentage of New Leads (the Leads by Source flag's share). */
    noSource: number | null;
  };
  /** Why each null part is not shown. */
  notAvailable: Record<string, string>;
  flags: Record<SalesKpiKey | SalesChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** Departments of the people who own leads in the reader's scope, A to Z; NO_DEPARTMENT_FILTER ("No department") last when an owner has none. */
    departments: Array<{ id: string; name: string }>;
    /** People who own leads in the reader's scope, A to Z. */
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
