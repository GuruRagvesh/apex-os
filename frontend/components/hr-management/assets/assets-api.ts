// Assets tab client. Reads go through the HR endpoints (/hr-analytics/assets*),
// HR and admins only. Every action calls the EXISTING Inventory endpoint with
// the same body the Inventory page sends, so the server's rules and audit
// trail are unchanged:
//   Add asset          POST  /asset-registry               (HR or admin)
//   Edit               PATCH /asset-registry/:id           (HR or admin)
//   Resolve            POST  /asset-registry/allocations/:id/resolve (HR or admin; Inventory's own dialog)
//   + New type         POST  /asset-registry with assetTypeName + codePrefix (as Inventory)
//   Issue              POST  /assets/allocations           (admins)
//   Return             POST  /assets/allocations/:id/return (admins)
//   Repair             POST  /assets/repairs               (admins)
//   Back from repair   PATCH /assets/repairs/:id {status: COMPLETED} (admins)
//   Decide a ticket    POST  /asset-tickets/:id/decide     (admins or an HR ticket handler)
//   Decide an old row  PATCH /assets/requests/:id {status} (admins)
import { api, unwrap as r } from '@apex/shared-auth';
import type { AssetsRegisterData, AssetsRequestsData, AssetStory, AssetsTabData } from './assets-types';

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
  register: (f: AssetsFilters, view: string, attention: boolean) => [...assetsKeys.all, 'register', f, view, attention] as const,
  requests: (f: AssetsFilters) => [...assetsKeys.all, 'requests', f] as const,
  story: (id: string) => [...assetsKeys.all, 'story', id] as const,
};

/** The fields of the Add / Edit form, as the Inventory registry form names them. */
export interface AssetFields {
  assetCode?: string;
  assetTypeId?: string;
  assetTypeName?: string;
  codePrefix?: string;
  /** Sent only for old items with no brand yet; otherwise the server makes it from brand + model. */
  brandModel?: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  /** Only for types that have specs. Numbers are sent as typed; the server checks them. */
  specs?: { cpu?: string; ramGb?: string; storageGb?: string; other?: string } | null;
  warrantyEndsOn?: string;
  condition?: '' | 'WORKING' | 'DAMAGED';
  entityName?: string;
  ownership: 'OWNED' | 'RENTED';
  specification?: string;
  vendorName?: string;
  acquisitionDate?: string;
  purchaseCost?: string;
  monthlyRent?: string;
  chargerIncluded?: 'true' | 'false';
  notes?: string;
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
  register: (f: AssetsFilters, view: 'asset' | 'person', attention: boolean) =>
    r<AssetsRegisterData>(api.get('/hr-analytics/assets/register', { params: params({ ...narrow(f), view, attention: attention ? '1' : undefined }) })),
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
  editAsset: (id: string, body: Partial<AssetFields>) => r(api.patch(`/asset-registry/${encodeURIComponent(id)}`, body)),
  issue: (body: IssueFields) => r(api.post('/assets/allocations', blank(body))),
  returnItem: (allocationId: string, body: ReturnFields) => r(api.post(`/assets/allocations/${encodeURIComponent(allocationId)}/return`, blank(body))),
  repair: (body: RepairFields) => r(api.post('/assets/repairs', blank(body))),
  backFromRepair: (repairId: string, completedDate: string) => r(api.patch(`/assets/repairs/${encodeURIComponent(repairId)}`, { status: 'COMPLETED', completedDate })),
  decideTicket: (requestId: string, body: { decision: 'ACCEPTED' | 'REJECTED'; reason?: string; note?: string }) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/decide`, blank(body))),
  decideLegacy: (requestId: string, status: 'APPROVED' | 'REJECTED', adminRemark?: string) => r(api.patch(`/assets/requests/${encodeURIComponent(requestId)}`, blank({ status, adminRemark }))),
};
