/**
 * Response shape of GET /api/insights/assets, mirrored from the backend
 * (backend/src/modules/platform/insights/assets/assets-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 */
import type { DepartmentRef } from '../insights-types';

export type OwnershipWord = 'OURS' | 'RENTED' | 'NOT_SET';
export type RequestKind = 'NEW_ITEM' | 'REPLACEMENT' | 'SEVERAL_ITEMS' | 'REPAIR' | 'DAMAGE' | 'RETURN' | 'OTHER';
export type CheckKind =
  | 'TYPED_NAME'
  | 'LINK_NOT_FOUND'
  | 'HOLDER_LEFT'
  | 'HR_TO_CONFIRM'
  | 'UNCLEAR_RECORD'
  | 'REPAIR_STILL_OPEN'
  | 'REPAIR_NO_ITEM'
  | 'RENT_NOT_PAID';

export interface KindRow {
  kind: string | null;
  withPeople: number;
  spare: number | null;
  inRepair: number | null;
}

export interface RequestRow {
  kind: RequestKind;
  label: string;
  requests: number;
  oldest: string;
}

export interface HolderItemRow {
  id: string;
  userId: string | null;
  name: string;
  link: 'LINKED' | 'TYPED_NAME' | 'LINK_NOT_FOUND';
  department: DepartmentRef | null;
  hasLeft: boolean | null;
  assetCode: string;
  kind: string | null;
  item: string;
  since: string;
  ownership: OwnershipWord;
  inRepair: boolean;
}

export interface RepairRow {
  assetId: string;
  assetCode: string;
  kind: string | null;
  item: string;
  since: string | null;
  days: number | null;
}

export interface RentMonth {
  month: string;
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
  month: { key: string; from: string; to: string; isCurrent: boolean };
  year: { label: string; from: string; to: string };
  departmentView: boolean;
  numbers: {
    items: number | null;
    withPeople: number;
    spare: number | null;
    inRepair: number | null;
    requestsWaiting: number;
    rentThisMonth: number | null;
  };
  rentRecords: { records: number; paid: number } | null;
  longestRepairDays: number | null;
  unclearItems: number | null;
  leftOut: { holders: number; requests: number } | null;
  kinds: KindRow[];
  requests: RequestRow[];
  holders: HolderItemRow[];
  repairs: RepairRow[] | null;
  rent: RentMonth[] | null;
  checks: CheckRow[];
  notes: { department: string | null; unlinked: string | null };
}
