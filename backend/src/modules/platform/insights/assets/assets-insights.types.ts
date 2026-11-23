/**
 * Response shape of GET /api/insights/assets/dashboard (Night Blue).
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - The only money is asset rent, in rupees (two decimals at most).
 *    No purchase cost, repair cost or recharge amount is ever sent.
 *  - Person lists are A to Z by name.
 */
import type { AssetsChartKey, AssetsKpiKey, ItemState } from './assets.definitions';


/** One group of chart 3: a department, "No department", "Holder not in Apex" or "Unassigned". */
export interface AssetsGroupRow {
  key: string;
  label: string;
  /** Items in the group; the groups add up to Total Assets. */
  total: number;
  /** Items per type key (see `types`). */
  counts: Record<string, number>;
}

export interface AssetsDashboardData {
  today: string;
  month: { key: string; from: string; to: string; isCurrent: boolean };
  year: { label: string; from: string; to: string };
  /** False when anything narrows the view: then Spare and rent are null. */
  wholeCompany: boolean;
  kpis: {
    totalAssets: number;
    assigned: number;
    /** Assigned as a share of Total Assets (percentOf, one decimal); null when Total Assets is 0. */
    assignedPercent: number | null;
    spare: number | null;
    /** Spare as a share of Total Assets (percentOf); null when Spare is not shown or Total Assets is 0. */
    sparePercent: number | null;
    inRepair: number;
    pendingRequests: { value: number; oldest: string | null };
    /** Null outside the whole-company view; rupees null when the month has no rent records. */
    monthlyRent: { rupees: number | null; records: number; paid: number } | null;
    heldByLeavers: number;
    longestRepairDays: number | null;
  };
  charts: {
    rentByMonth: Array<{ month: string; rupees: number | null }> | null;
    assetsByStatus: Array<{ state: Exclude<ItemState, 'GONE'>; label: string; count: number }>;
    byDepartmentAndType: { types: Array<{ key: string; label: string }>; rows: AssetsGroupRow[] };
    assetsVsHeadcount: Array<{ key: string; label: string; headcount: number; assets: number }>;
    requestsTrend: Array<{ month: string; raised: number | null }>;
    repairByDepartment: Array<{ key: string; label: string; inRepair: number }>;
  };
  /** "Needs attention", decided on the server from ASSETS_FLAG_RULES. */
  flags: Record<AssetsKpiKey | AssetsChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** Department choices A to Z, then NO_DEPARTMENT_FILTER ('none') = No department. */
    departments: Array<{ value: string; label: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
