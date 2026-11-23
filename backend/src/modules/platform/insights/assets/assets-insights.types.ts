/**
 * Response shape of GET /api/insights/assets.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - The only money is asset rent, in rupees (two decimals at most).
 *    No purchase cost, repair cost or recharge amount is ever sent.
 *  - Person lists are A to Z by name.
 */
import type { DepartmentRef } from '../attendance/attendance-insights.types';
import type { AssetsChartKey, AssetsKpiKey, CheckKind, ItemState, OwnershipWord, RequestKind } from './assets.definitions';

export interface KindRow {
  /** Item kind as named in Apex, e.g. "Laptop"; null = no kind set. */
  kind: string | null;
  withPeople: number;
  /** Null under a department filter. */
  spare: number | null;
  inRepair: number | null;
}

export interface RequestRow {
  kind: RequestKind;
  label: string;
  requests: number;
  /** The day the oldest waiting request was raised, 'yyyy-MM-dd'. */
  oldest: string;
}

export interface HolderItemRow {
  /** Allocation id. */
  id: string;
  /** The holder as a person in Apex, or null for a typed name / unknown ID. */
  userId: string | null;
  /** The person's name in Apex, or the name exactly as typed. */
  name: string;
  /** TYPED_NAME and LINK_NOT_FOUND: the name is shown as typed. */
  link: 'LINKED' | 'TYPED_NAME' | 'LINK_NOT_FOUND';
  department: DepartmentRef | null;
  /** Sign-in off or last working day passed. Null when not linked. */
  hasLeft: boolean | null;
  assetCode: string;
  kind: string | null;
  item: string;
  /** 'yyyy-MM-dd'. */
  since: string;
  ownership: OwnershipWord;
  inRepair: boolean;
}

export interface RepairRow {
  assetId: string;
  assetCode: string;
  kind: string | null;
  item: string;
  /** Repair date or report date of the oldest open repair record; null when the item has none. */
  since: string | null;
  days: number | null;
}

export interface RentMonth {
  /** 'yyyy-MM'. */
  month: string;
  /** Rupees; null when no rent is recorded for the month, or the month is still ahead. */
  rupees: number | null;
  records: number;
  paid: number;
}

export interface CheckRow {
  kind: CheckKind;
  label: string;
  rule: string;
  count: number;
}

export interface AssetsData {
  today: string;
  /** The month the rent number is for. */
  month: { key: string; from: string; to: string; isCurrent: boolean };
  year: { label: string; from: string; to: string };
  /** True when an admin's top-bar department narrows the page. */
  departmentView: boolean;
  numbers: {
    items: number | null;
    withPeople: number;
    spare: number | null;
    inRepair: number | null;
    requestsWaiting: number;
    rentThisMonth: number | null;
  };
  /** Rent records of the month and how many are marked paid; null when rent is not shown. */
  rentRecords: { records: number; paid: number } | null;
  /** Longest open repair in days, for the "in repair" tile; null when not known. */
  longestRepairDays: number | null;
  /** Items still here whose record does not add up (in "needs a check"); null under a department. */
  unclearItems: number | null;
  /** Under a department: hand-outs and requests left out because the holder is not a linked person. */
  leftOut: { holders: number; requests: number } | null;
  kinds: KindRow[];
  requests: RequestRow[];
  holders: HolderItemRow[];
  /** Null under a department filter. */
  repairs: RepairRow[] | null;
  /** One point per month of the financial year; null under a department filter or when no rent is recorded at all. */
  rent: RentMonth[] | null;
  checks: CheckRow[];
  notes: { department: string | null; unlinked: string | null };
}

// ── GET /api/insights/assets/dashboard (Night Blue) ─────────────────────────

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
    spare: number | null;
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
    /** Department choices (value 'none' = No department), A to Z. */
    departments: Array<{ value: string; label: string }>;
    people: Array<{ id: string; name: string; departmentId: string | null }>;
  };
}
