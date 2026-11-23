// Response shape of GET /api/insights/assets/dashboard (insights dashboard 07,
// Night Blue). Mirrors backend/src/modules/platform/insights/assets/assets-insights.types.ts
// (AssetsDashboardData); the frontend never imports backend files.

export type AssetsKpiKey = 'totalAssets' | 'assigned' | 'spare' | 'inRepair' | 'pendingRequests' | 'monthlyRent';
export type AssetsChartKey = 'rentByMonth' | 'assetsByStatus' | 'byDepartmentAndType' | 'assetsVsHeadcount' | 'requestsTrend' | 'repairByDepartment';

export interface AssetsGroupRow {
  key: string;
  /** A department, "No department", "Holder not in Apex" or "Unassigned" (named by the server). */
  label: string;
  total: number;
  counts: Record<string, number>;
}

export interface AssetsDashboardData {
  today: string;
  month: { key: string; from: string; to: string; isCurrent: boolean };
  year: { label: string; from: string; to: string };
  /** False when anything narrows the view: Spare and rent are then null. */
  wholeCompany: boolean;
  kpis: {
    totalAssets: number;
    assigned: number;
    /** Share of Total Assets from the server (one decimal); null when Total Assets is 0. */
    assignedPercent: number | null;
    spare: number | null;
    /** Share of Total Assets from the server; null when Spare is not shown or Total Assets is 0. */
    sparePercent: number | null;
    inRepair: number;
    pendingRequests: { value: number; oldest: string | null };
    monthlyRent: { rupees: number | null; records: number; paid: number } | null;
    heldByLeavers: number;
    longestRepairDays: number | null;
  };
  charts: {
    rentByMonth: Array<{ month: string; rupees: number | null }> | null;
    assetsByStatus: Array<{ state: string; label: string; count: number }>;
    byDepartmentAndType: { types: Array<{ key: string; label: string }>; rows: AssetsGroupRow[] };
    assetsVsHeadcount: Array<{ key: string; label: string; headcount: number; assets: number }>;
    requestsTrend: Array<{ month: string; raised: number | null }>;
    repairByDepartment: Array<{ key: string; label: string; inRepair: number }>;
  };
  /** "Needs attention", decided on the server. */
  flags: Record<AssetsKpiKey | AssetsChartKey, boolean>;
  filters: {
    departmentId: string | null;
    personId: string | null;
    /** Value NO_DEPARTMENT_FILTER (insights-types.ts) = No department. */
    departments: Array<{ value: string; label: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}

export interface AssetsDashboardQuery {
  month?: string;
  departmentId?: string;
  personId?: string;
}
