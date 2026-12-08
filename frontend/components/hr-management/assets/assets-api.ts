// Assets tab client. Reads go through the HR endpoints (/hr-analytics/assets*),
// HR and admins only. Every action calls the EXISTING Inventory endpoint with
// the same body the Inventory page sends, so the server's rules and audit
// trail are unchanged:
//   Add asset          POST  /asset-registry               (HR or admin)
//   Add many (2–50)    POST  /asset-registry/bulk          (HR or admin; same body + count, serialNumbers)
//   Edit               PATCH /asset-registry/:id           (HR or admin)
//   Resolve            POST  /asset-registry/allocations/:id/resolve (HR or admin; Inventory's own dialog)
//   + New type         POST  /asset-registry with assetTypeName + codePrefix (as Inventory)
//   Mark missing       POST  /asset-registry/:id/missing   (HR or admin)
//   Found              POST  /asset-registry/:id/found     (HR or admin)
//   Retire             POST  /asset-registry/:id/retire    (HR or admin; 409 while someone holds it)
//   Issue              POST  /assets/allocations           (admins)
//   Return             POST  /assets/allocations/:id/return (admins)
//   Repair             POST  /assets/repairs               (admins)
//   Back from repair   PATCH /assets/repairs/:id {status: COMPLETED} (admins)
//   Decide a ticket    POST  /asset-tickets/:id/decide     (admins or an HR ticket handler)
//   Decide an old row  PATCH /assets/requests/:id {status} (admins)
//   Mark ready         POST  /asset-tickets/:id/ready       (the same people who decide; after approval)
//   Handed over        POST  /asset-tickets/:id/handed-over (after Mark ready; a transfer moves the item)
import { api, unwrap as r } from '@apex/shared-auth';
import type { AssetCondition, AssetSpecs, AssetsRegisterData, AssetsRequestsData, AssetStory, AssetsTabData } from './assets-types';

export interface AssetsFilters {
  from: string;
  to: string;
  departmentId: string;
  typeId: string;
  search: string;
}

export function params(f: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'string' && v.trim() !== '').map(([k, v]) => [k, (v as string).trim()]));
}

const narrow = (f: AssetsFilters) => ({ departmentId: f.departmentId, typeId: f.typeId, search: f.search });

export const assetsKeys = {
  all: ['hr-analytics', 'assets'] as const,
  analytics: (f: AssetsFilters) => [...assetsKeys.all, 'analytics', f] as const,
  register: (f: AssetsFilters, view: string, attention: boolean, retired = false) => [...assetsKeys.all, 'register', f, view, attention, retired] as const,
  requests: (f: AssetsFilters) => [...assetsKeys.all, 'requests', f] as const,
  story: (id: string) => [...assetsKeys.all, 'story', id] as const,
};

/** The fields of the Add / Edit form, as the Inventory registry form names them. */
export interface AssetFields {
  assetCode?: string;
  assetTypeId?: string;
  assetTypeName?: string;
  codePrefix?: string;
  /** Older screens send this; the HR form sends brand and model and the server joins them into it. */
  brandModel?: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  /** Types with hasSpecs only. Text values. */
  specs?: AssetSpecs | null;
  /** yyyy-MM-dd */
  warrantyEndsOn?: string;
  condition?: AssetCondition | '';
  entityName?: string;
  ownership: 'OWNED' | 'RENTED';
  specification?: string;
  modelNumber?: string;
  vendorName?: string;
  acquisitionDate?: string;
  purchaseCost?: string;
  monthlyRent?: string;
  chargerIncluded?: 'true' | 'false';
  notes?: string;
}

/** Bulk add: the Add form's fields plus how many (1–50) and, optionally, one serial number per item. */
export interface BulkAssetFields extends AssetFields {
  count: number;
  serialNumbers?: string[];
}

/** What bulk add returns: the created items' ids and Asset IDs, in order. */
export interface BulkAddResult {
  batchId: string | null;
  count: number;
  assets: Array<{ id: string; assetCode: string }>;
}

export interface IssueFields {
  assetId: string;
  employeeId: string;
  employeeName: string;
  fromDate: string;
  conditionAtIssue?: string;
  remarks?: string;
}

export interface ReturnFields {
  toDate: string;
  conditionAtReturn?: string;
  needsRepair: boolean;
  remarks?: string;
}

export interface MissingFields {
  /** yyyy-MM-dd, required. */
  missingSince: string;
  lastSeenNote?: string;
}

/** Found again: an optional note (where it turned up). */
export interface FoundFields {
  note?: string;
}

/** Why an item leaves the active register. */
export type RetireStatus = 'SCRAPPED' | 'SOLD' | 'LOST' | 'RETURNED_TO_VENDOR';

export interface RetireFields {
  status: RetireStatus;
  /** Required, at most 500 characters. */
  reason: string;
}

export interface RepairFields {
  assetId: string;
  brand: string;
  issues: string;
  specification?: string;
  reportedDate?: string;
  repairVendor?: string;
  estimatedCost?: string;
}

const blank = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>;

export const assetsApi = {
  analytics: (f: AssetsFilters) => r<AssetsTabData>(api.get('/hr-analytics/assets', { params: params({ from: f.from, to: f.to, ...narrow(f) }) })),
  register: (f: AssetsFilters, view: 'asset' | 'person', attention: boolean, retired = false) =>
    r<AssetsRegisterData>(api.get('/hr-analytics/assets/register', { params: params({ ...narrow(f), view, attention: attention ? '1' : undefined, retired: retired ? '1' : undefined }) })),
  requests: (f: AssetsFilters) => r<AssetsRequestsData>(api.get('/hr-analytics/assets/requests', { params: params(narrow(f)) })),
  story: (id: string) => r<AssetStory>(api.get(`/hr-analytics/assets/items/${encodeURIComponent(id)}/story`)),
  /** The register as CSV (the rows shown). Authenticated, so not a plain link. */
  downloadCsv: async (f: AssetsFilters, attention: boolean) => {
    const blob = await r<Blob>(api.get('/hr-analytics/assets/register/export.csv', { params: params({ ...narrow(f), attention: attention ? '1' : undefined }), responseType: 'blob' }));
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = 'asset-register.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  nextCode: (typeId: string) => r<{ prefix: string | null; assetCode: string | null }>(api.get('/asset-registry/next-code', { params: { typeId } })),
  people: () => r<Array<{ id: string; name: string; employeeId?: string | null; employeeCode?: string | null; departmentName?: string | null }>>(api.get('/asset-forms/recipients')),
  addAsset: (body: AssetFields) => r<{ assetCode?: string }>(api.post('/asset-registry', blank(body))),
  addAssets: (body: BulkAssetFields) => r<BulkAddResult>(api.post('/asset-registry/bulk', blank(body))),
  editAsset: (id: string, body: Partial<AssetFields>) => r(api.patch(`/asset-registry/${encodeURIComponent(id)}`, body)),
  markMissing: (id: string, body: MissingFields) => r(api.post(`/asset-registry/${encodeURIComponent(id)}/missing`, blank(body))),
  markFound: (id: string, body: FoundFields = {}) => r(api.post(`/asset-registry/${encodeURIComponent(id)}/found`, blank(body))),
  retire: (id: string, body: RetireFields) => r(api.post(`/asset-registry/${encodeURIComponent(id)}/retire`, body)),
  issue: (body: IssueFields) => r(api.post('/assets/allocations', blank(body))),
  returnItem: (allocationId: string, body: ReturnFields) => r(api.post(`/assets/allocations/${encodeURIComponent(allocationId)}/return`, blank(body))),
  repair: (body: RepairFields) => r(api.post('/assets/repairs', blank(body))),
  backFromRepair: (repairId: string, completedDate: string) => r(api.patch(`/assets/repairs/${encodeURIComponent(repairId)}`, { status: 'COMPLETED', completedDate })),
  decideTicket: (requestId: string, body: { decision: 'ACCEPTED' | 'REJECTED'; reason?: string; note?: string }) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/decide`, blank(body))),
  decideLegacy: (requestId: string, status: 'APPROVED' | 'REJECTED', adminRemark?: string) => r(api.patch(`/assets/requests/${encodeURIComponent(requestId)}`, blank({ status, adminRemark }))),
  markReady: (requestId: string) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/ready`, {})),
  handedOver: (requestId: string) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/handed-over`, {})),
};
