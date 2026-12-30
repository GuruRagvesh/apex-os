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
//   Import workbook    POST  /assets/import/analyze, then /assets/import (admins; Inventory's import)
//   On behalf of mgr   POST  /asset-tickets/:id/manager-decision {decision, reason} (admins only, while it waits for the manager)
//   Request photos     GET/POST /asset-tickets/:id/attachments, GET/DELETE .../attachments/:photoId
//                      (the requester and HR; downloads are fetched as a blob, never a URL)
import { api, unwrap as r } from '@apex/shared-auth';
import { httpMessage } from '../http-error';
import type { AssetCondition, AssetSpecs, AssetsRegisterData, AssetsRequestsData, AssetStory, AssetsTabData } from './assets-types';

export interface AssetsFilters {
  from: string;
  to: string;
  departmentId: string;
  typeId: string;
  search: string;
  /** The header filters; '' = all. Values are the ids the server sends in `filters`. */
  category: string;
  entity: string;
  model: string;
  status: string;
  ownership: string;
  year: string;
  warranty: string;
  age: string;
  /** "missing": rented items with no monthly rent (opened from the Monthly rent card). */
  rent: string;
}

export const EMPTY_FILTERS: AssetsFilters = { from: '', to: '', departmentId: '', typeId: '', search: '', category: '', entity: '', model: '', status: '', ownership: '', year: '', warranty: '', age: '', rent: '' };

/** The filters that narrow the items (everything but the dates). */
export const NARROWING = ['departmentId', 'typeId', 'search', 'category', 'entity', 'model', 'status', 'ownership', 'year', 'warranty', 'age', 'rent'] as const;

/** What each key may hold when read back from the address bar; anything else is dropped (the server would refuse it). */
const URL_RULES: Record<keyof AssetsFilters, RegExp> = {
  from: /^\d{4}-(0[1-9]|1[0-2])$/,
  to: /^\d{4}-(0[1-9]|1[0-2])$/,
  departmentId: /^[A-Za-z0-9_-]{1,64}$/,
  typeId: /^[A-Za-z0-9_-]{1,64}$/,
  search: /^[\s\S]{1,100}$/,
  category: /^[\s\S]{1,80}$/,
  entity: /^[\s\S]{1,60}$/,
  model: /^[\s\S]{1,200}$/,
  status: /^(IN_USE|SPARE|RESERVED|IN_REPAIR|DAMAGED|MISSING|WITH_LEAVER)$/,
  ownership: /^(OWNED|RENTED)$/,
  year: /^fy\d{4}$/,
  warranty: /^(active|soon|ended|unknown)$/,
  age: /^([0-4]|unk)$/,
  rent: /^missing$/,
};
const FILTER_KEYS = Object.keys(EMPTY_FILTERS) as Array<keyof AssetsFilters>;

/** The filters written in the address bar (`?category=…&status=…`); unknown or invalid values are ignored. */
export function filtersFromSearch(search: string): AssetsFilters {
  const q = new URLSearchParams(search);
  const out: AssetsFilters = { ...EMPTY_FILTERS };
  for (const key of FILTER_KEYS) {
    const v = (q.get(key) ?? '').trim();
    if (v && URL_RULES[key].test(v)) out[key] = v;
  }
  return out;
}

/** The address bar's query with the filters written in (empty ones removed); other parameters are kept. */
export function searchWithFilters(search: string, f: AssetsFilters): string {
  const q = new URLSearchParams(search);
  for (const key of FILTER_KEYS) {
    const v = f[key].trim();
    if (v) q.set(key, v);
    else q.delete(key);
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Any filter picked, the dates included (they narrow the items to those added in them). */
export const anyFilter = (f: AssetsFilters) => [...NARROWING, 'from', 'to'].some((k) => f[k as keyof AssetsFilters].trim() !== '');

export function params(f: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'string' && v.trim() !== '').map(([k, v]) => [k, (v as string).trim()]));
}

const narrow = (f: AssetsFilters) => Object.fromEntries(NARROWING.map((k) => [k, f[k]])) as Record<(typeof NARROWING)[number], string>;

export const assetsKeys = {
  all: ['hr-analytics', 'assets'] as const,
  analytics: (f: AssetsFilters) => [...assetsKeys.all, 'analytics', f] as const,
  register: (f: AssetsFilters, view: string, attention: boolean, retired = false) => [...assetsKeys.all, 'register', f, view, attention, retired] as const,
  requests: (f: AssetsFilters) => [...assetsKeys.all, 'requests', f] as const,
  story: (id: string) => [...assetsKeys.all, 'story', id] as const,
  checks: () => [...assetsKeys.all, 'checks'] as const,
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

/** What an import would do to who-has-what (backend asset-workbook-merge MergeReport). */
export interface WorkbookAssignments {
  created: number; updated: number; closed: number; unchanged: number; statusChanged: number;
  newAssets: string[]; checkWithHr: string[]; keptApexChanges: string[]; skippedAssets: string[];
  namesNotInApex: Record<string, number>; ambiguousNames: Record<string, number>; employeeIdsNotInApex?: Record<string, number>;
  datesToCheck?: string[]; changes: string[]; notes: string[];
  /** The same report, one plain-words line per asset and person. */
  items?: WorkbookItem[];
}
export interface WorkbookItem {
  kind: 'GIVEN' | 'RETURNED' | 'UPDATED' | 'STATUS' | 'CHECK' | 'KEPT' | 'SKIPPED' | 'DATES';
  code: string;
  person: string | null;
  text: string;
  fields?: Array<{ label: string; before: string; after: string }>;
}
/** POST /assets/import/analyze: nothing is saved. `category` is the sheet kind Apex read it as. */
export interface WorkbookAnalysis {
  canImport: boolean;
  sheets: Array<{ name: string; category: string; rows: number }>;
  ignoredSheets: string[];
  errorCount: number;
  errors: string[];
  assignments?: WorkbookAssignments | null;
  /** Rows the AI listed as doubts (its ISSUES list): shown, never imported. */
  issueCount?: number;
  issues?: Array<{ sheet: string; row: string; problem: string }>;
  /** What goes to the "To check" list after the import (the AI's real notes + Apex's own checks). */
  checkCount?: number;
  checks?: Array<Omit<CheckItem, 'id' | 'status' | 'closedByName' | 'closedAt' | 'createdAt'>>;
}

/** One item on Inventory's "To check" list (asset_check_items). */
export interface CheckItem {
  id: string;
  source: 'AI' | 'APEX';
  sheet: string;
  row: string | null;
  assetCode: string | null;
  person: string | null;
  text: string;
  status: 'OPEN' | 'DONE' | 'NOT_NEEDED';
  closedByName: string | null;
  closedAt: string | null;
  createdAt: string;
}
export interface CheckList { open: CheckItem[]; closed: CheckItem[]; openCodes: string[] }
import type { ImportFormat } from '../../ui/import-formats';
export type { ImportFormat };
export interface WorkbookImportResult {
  alreadyImported?: boolean;
  /** New "To check" items added (a file imported before the list existed still gets them). */
  checksAdded?: number;
  importedAt?: string | null;
  importedByName?: string | null;
  summary: Record<string, number>;
  ignoredSheets?: string[];
  /** What the import did to who-has-what (absent when this file was already imported). */
  assignments?: WorkbookAssignments | null;
}

const workbookBody = (file: File) => {
  const body = new FormData();
  body.append('file', file);
  return body;
};

export const assetsApi = {
  analytics: (f: AssetsFilters) => r<AssetsTabData>(api.get('/hr-analytics/assets', { params: params({ from: f.from, to: f.to, ...narrow(f) }) })),
  register: (f: AssetsFilters, view: 'asset' | 'person', attention: boolean, retired = false) =>
    r<AssetsRegisterData>(api.get('/hr-analytics/assets/register', { params: params({ from: f.from, to: f.to, ...narrow(f), view, attention: attention ? '1' : undefined, retired: retired ? '1' : undefined }) })),
  requests: (f: AssetsFilters) => r<AssetsRequestsData>(api.get('/hr-analytics/assets/requests', { params: params(narrow(f)) })),
  /** The "To check" list (HR, admins, super admin). */
  checks: () => r<CheckList>(api.get('/asset-registry/checks')),
  setCheck: (id: string, status: CheckItem['status']) => r(api.post(`/asset-registry/checks/${encodeURIComponent(id)}/status`, { status })),
  story: (id: string) => r<AssetStory>(api.get(`/hr-analytics/assets/items/${encodeURIComponent(id)}/story`)),
  /** HR's asset workbook, the same import as Inventory (admins only on the server): check first, then import. */
  analyzeWorkbook: (file: File) => r<WorkbookAnalysis>(api.post('/assets/import/analyze', workbookBody(file), { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 })),
  importWorkbook: (file: File) => r<WorkbookImportResult>(api.post('/assets/import', workbookBody(file), { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 })),
  /** The three AI prompts (copied, never shown). */
  importPrompts: () => r<Record<ImportFormat, string>>(api.get('/assets/import/prompts')),
  downloadWorkbookTemplate: async (format: ImportFormat = 'xlsx') => {
    const blob = await r<Blob>(api.get(`/assets/import/template.${format}`, { responseType: 'blob' }));
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = `apex-asset-import-template.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  /** The register as CSV (the rows shown). Authenticated, so not a plain link. */
  downloadCsv: async (f: AssetsFilters, attention: boolean) => {
    const blob = await r<Blob>(api.get('/hr-analytics/assets/register/export.csv', { params: params({ from: f.from, to: f.to, ...narrow(f), attention: attention ? '1' : undefined }), responseType: 'blob' }));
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
  /** Give to a colleague: the handover form to the giver and the issuance form to the colleague (or the one still missing). */
  sendTransferForms: (requestId: string) => r<{ sent: Array<{ recipientName: string }> }>(api.post('/asset-forms/transfer', { assetRequestId: requestId })),
  handedOver: (requestId: string) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/handed-over`, {})),
  /** Admins only, while it waits for the manager: decide on the manager's behalf; the reason is required (the server says 400 without it). */
  managerOnBehalf: (requestId: string, body: { decision: 'APPROVED' | 'REJECTED'; reason: string; note?: string }) => r(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/manager-decision`, blank(body))),
};

/* ── Photos on asset requests (Block 7 item 3b). The server checks the bytes again; these mirror its limits. ── */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_MAX_COUNT = 5;

/** One photo as the server lists it (never a storage reference or URL). */
export interface RequestPhoto {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
  /** The uploader, while the request is open. */
  canDelete?: boolean;
}

/** Why a picked file cannot be sent, or null when it can. */
export function photoProblem(file: { type: string; size: number }): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return 'Photos must be JPEG, PNG or WebP images.';
  if (file.size > PHOTO_MAX_BYTES) return 'Photos are limited to 5 MB each.';
  return null;
}

/** "1.2 MB", "340 KB". */
export function photoSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const photosUrl = (requestId: string) => `/asset-tickets/${encodeURIComponent(requestId)}/attachments`;

/** How a request's description starts when it replaces something damaged (office supplies). */
export const DAMAGED = 'Damaged: ';

export const assetPhotosApi = {
  list: (requestId: string) => r<RequestPhoto[]>(api.get(photosUrl(requestId))),
  upload: (requestId: string, file: File) => {
    const body = new FormData();
    body.append('file', file);
    return r<RequestPhoto>(api.post(photosUrl(requestId), body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }));
  },
  /** Office supplies already received: what is damaged, and a photo when there is one. */
  reportDamage: (requestId: string, file: File | null, note: string) => {
    const body = new FormData();
    body.append('note', note);
    if (file) body.append('file', file);
    return r<RequestPhoto>(api.post(`/asset-tickets/${encodeURIComponent(requestId)}/damage`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }));
  },
  remove: (requestId: string, photoId: string) => r(api.delete(`${photosUrl(requestId)}/${encodeURIComponent(photoId)}`)),
  /** Authenticated download: fetched as a blob and saved, so no link to the file ever exists. */
  download: async (requestId: string, photo: Pick<RequestPhoto, 'id' | 'fileName'>) => {
    const blob = await r<Blob>(api.get(`${photosUrl(requestId)}/${encodeURIComponent(photo.id)}`, { responseType: 'blob' }));
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = photo.fileName || 'photo';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};

/** Uploads photos one at a time; one "name: reason" line per photo that failed. Never stops at the first. */
export async function uploadPhotos(requestId: string, files: File[], upload: (requestId: string, file: File) => Promise<unknown> = assetPhotosApi.upload): Promise<string[]> {
  const errors: string[] = [];
  for (const file of files) {
    try {
      await upload(requestId, file);
    } catch (e) {
      errors.push(`${file.name}: ${httpMessage(e) ?? 'Could not upload this photo. Try again from the ticket.'}`);
    }
  }
  return errors;
}
